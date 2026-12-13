import UTIF from 'utif';

export interface TiffConversionResult {
  blob: Blob;
  width: number;
  height: number;
  is16Bit: boolean;
  pageCount: number;
}

/**
 * Checks whether a given file, blob, or file name is a TIFF image.
 */
export function isTiffFile(fileOrName: File | Blob | string): boolean {
  if (typeof fileOrName === 'string') {
    return /\.(tiff?|tif)$/i.test(fileOrName);
  }
  if (fileOrName instanceof File && /\.(tiff?|tif)$/i.test(fileOrName.name)) {
    return true;
  }
  if (fileOrName.type === 'image/tiff' || fileOrName.type === 'image/tif') {
    return true;
  }
  if (fileOrName instanceof File && !fileOrName.type && /\.(tiff?|tif)$/i.test(fileOrName.name)) {
    return true;
  }
  return false;
}

/**
 * Converts a scientific or standard TIFF image (including 16-bit fluorescence microscopy images
 * and multi-slice Z-stacks) into a web-displayable, auto-contrasted 8-bit PNG Blob.
 */
export async function convertTiffToPngBlob(fileOrBlob: File | Blob): Promise<TiffConversionResult> {
  const buffer = await fileOrBlob.arrayBuffer();
  const ifds = UTIF.decode(buffer);
  if (!ifds || ifds.length === 0) {
    throw new Error('TIFFファイルのデコードに失敗しました（無効なTIFFファイルです）');
  }

  // Decode the primary image directory
  UTIF.decodeImage(buffer, ifds[0]);
  const primaryIfd = ifds[0];
  const width = primaryIfd.width;
  const height = primaryIfd.height;
  if (!width || !height) {
    throw new Error('TIFF画像の解像度情報を取得できませんでした');
  }

  const pixelCount = width * height;
  const bpsArr = primaryIfd['t258'] as number[] | undefined;
  const bps = (bpsArr && bpsArr[0]) ? bpsArr[0] : 8;
  const samples = bpsArr ? bpsArr.length : (primaryIfd['t277'] ? (primaryIfd['t277'] as number[])[0] : 1);
  const photometric = primaryIfd['t262'] ? (primaryIfd['t262'] as number[])[0] : 1; // 0=WhiteIsZero, 1=BlackIsZero, 2=RGB
  const isLE = (primaryIfd as any).isLE !== false;
  const pageCount = ifds.length;
  const is16Bit = bps === 16 || bps === 12 || bps === 14;

  let rgba: Uint8ClampedArray;

  if (is16Bit && samples === 1) {
    // ─── 16-bit Grayscale (Fluorescence Microscopy Channel) ───
    const rawData = primaryIfd.data;
    const dataView = new DataView(rawData.buffer, rawData.byteOffset, rawData.byteLength);
    const uint16 = new Uint16Array(pixelCount);

    for (let i = 0; i < pixelCount; i++) {
      uint16[i] = dataView.getUint16(i * 2, isLE);
    }

    // If multi-slice Z-stack, compute Maximum Intensity Projection (MIP)
    if (pageCount > 1) {
      const maxPages = Math.min(pageCount, 50); // limit to 50 slices for performance
      for (let p = 1; p < maxPages; p++) {
        try {
          UTIF.decodeImage(buffer, ifds[p]);
          if (ifds[p].width === width && ifds[p].height === height && ifds[p].data) {
            const pData = ifds[p].data;
            const pView = new DataView(pData.buffer, pData.byteOffset, pData.byteLength);
            const pLE = (ifds[p] as any).isLE !== false;
            for (let i = 0; i < pixelCount; i++) {
              const v = pView.getUint16(i * 2, pLE);
              if (v > uint16[i]) uint16[i] = v;
            }
          }
        } catch (err) {
          console.warn(`[tiffConverter] Warning: could not decode slice ${p}:`, err);
        }
      }
    }

    // Auto-Contrast calculation (ImageJ-style Min/Max Auto B&C with 0.2% percentile clipping)
    let min = 65535;
    let max = 0;
    const hist = new Uint32Array(65536);

    for (let i = 0; i < pixelCount; i++) {
      const v = uint16[i];
      if (v < min) min = v;
      if (v > max) max = v;
      hist[v]++;
    }

    let pLow = min;
    let pHigh = max;

    if (max > min) {
      const lowTarget = Math.floor(pixelCount * 0.002);
      const highTarget = Math.floor(pixelCount * 0.998);

      let acc = 0;
      for (let i = min; i <= max; i++) {
        acc += hist[i];
        if (acc >= lowTarget) {
          pLow = i;
          break;
        }
      }

      acc = 0;
      for (let i = min; i <= max; i++) {
        acc += hist[i];
        if (acc >= highTarget) {
          pHigh = i;
          break;
        }
      }
    }

    if (pHigh <= pLow) pHigh = pLow + 1;
    const range = pHigh - pLow;
    rgba = new Uint8ClampedArray(pixelCount * 4);
    const invert = (photometric === 0); // WhiteIsZero

    for (let i = 0; i < pixelCount; i++) {
      const val = uint16[i];
      let norm = Math.round(((val - pLow) / range) * 255);
      if (norm < 0) norm = 0;
      else if (norm > 255) norm = 255;
      if (invert) norm = 255 - norm;

      const idx = i * 4;
      rgba[idx] = norm;
      rgba[idx + 1] = norm;
      rgba[idx + 2] = norm;
      rgba[idx + 3] = 255;
    }
  } else if (is16Bit && samples >= 3) {
    // ─── 16-bit RGB / Multi-Channel (Merged Fluorescence) ───
    const rawData = primaryIfd.data;
    const dataView = new DataView(rawData.buffer, rawData.byteOffset, rawData.byteLength);
    const r16 = new Uint16Array(pixelCount);
    const g16 = new Uint16Array(pixelCount);
    const b16 = new Uint16Array(pixelCount);

    let minR = 65535, maxR = 0;
    let minG = 65535, maxG = 0;
    let minB = 65535, maxB = 0;

    for (let i = 0; i < pixelCount; i++) {
      const offset = i * samples * 2;
      const r = dataView.getUint16(offset, isLE);
      const g = dataView.getUint16(offset + 2, isLE);
      const b = dataView.getUint16(offset + 4, isLE);
      r16[i] = r; g16[i] = g; b16[i] = b;

      if (r < minR) minR = r; if (r > maxR) maxR = r;
      if (g < minG) minG = g; if (g > maxG) maxG = g;
      if (b < minB) minB = b; if (b > maxB) maxB = b;
    }

    const rangeR = Math.max(1, maxR - minR);
    const rangeG = Math.max(1, maxG - minG);
    const rangeB = Math.max(1, maxB - minB);

    rgba = new Uint8ClampedArray(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const nr = Math.max(0, Math.min(255, Math.round(((r16[i] - minR) / rangeR) * 255)));
      const ng = Math.max(0, Math.min(255, Math.round(((g16[i] - minG) / rangeG) * 255)));
      const nb = Math.max(0, Math.min(255, Math.round(((b16[i] - minB) / rangeB) * 255)));

      const idx = i * 4;
      rgba[idx] = nr;
      rgba[idx + 1] = ng;
      rgba[idx + 2] = nb;
      rgba[idx + 3] = 255;
    }
  } else {
    // ─── Standard 8-bit Grayscale or RGB ───
    const rawRgba = UTIF.toRGBA8(primaryIfd);
    rgba = new Uint8ClampedArray(rawRgba);

    // Check if the image has extremely faint fluorescence intensities (e.g. max < 45 out of 255)
    let maxVal = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const b = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
      if (b > maxVal) maxVal = b;
    }

    if (maxVal > 0 && maxVal < 45) {
      const scale = 255 / maxVal;
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = Math.min(255, Math.round(rgba[i] * scale));
        rgba[i + 1] = Math.min(255, Math.round(rgba[i + 1] * scale));
        rgba[i + 2] = Math.min(255, Math.round(rgba[i + 2] * scale));
      }
    }
  }

  // Draw to offscreen canvas and convert to PNG Blob
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context not available');
  }

  const imgData = ctx.createImageData(width, height);
  imgData.data.set(rgba);
  ctx.putImageData(imgData, 0, 0);

  return new Promise<TiffConversionResult>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve({
          blob,
          width,
          height,
          is16Bit,
          pageCount,
        });
      } else {
        reject(new Error('PNGへの変換に失敗しました'));
      }
    }, 'image/png');
  });
}

/**
 * Converts a TIFF File into an equivalent PNG File (with .png extension and image/png type).
 * For 16-bit fluorescence microscopy images, auto-contrast stretching is applied automatically.
 */
export async function convertTiffToPngFile(file: File): Promise<File> {
  const result = await convertTiffToPngBlob(file);
  const baseName = file.name.replace(/\.(tiff?|tif)$/i, '');
  const pngName = `${baseName}.png`;
  return new File([result.blob], pngName, { type: 'image/png', lastModified: Date.now() });
}
