<p align="center">
  <img src="public/favicon.svg" alt="LabFlow" width="80" height="80">
</p>

<h1 align="center">LabFlow</h1>

<p align="center">
  <strong>Research Schedule Management Application</strong><br>
  Manage your experimental protocols, schedule, routines, and inventory all in one place.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-3.1.1-blue" alt="Version">
  <img src="https://img.shields.io/badge/license-BSL--1.1-green" alt="License">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey" alt="Platform">
</p>

---

## ✨ Overview

**LabFlow** is an integrated scheduling and management tool for researchers.
It provides all the essential management features needed for research activities in one place: from registering experimental protocols to scheduling them on the calendar, managing daily routines, tracking milestones, managing reagent inventory, and writing lab notebooks.

**No Installation Required** — Simply extract the archive and run the launch script (`start.bat` for Windows, `start.sh` for macOS/Linux).

## 🚀 Quick Start

### Download

1. Download the latest release for your OS (Windows, macOS Intel/Apple Silicon, or Linux) from the [Releases](../../releases) page.
2. Extract the archive to any folder.
3. Run the launcher:
   - **Windows**: Double-click `start.bat`.
   - **macOS/Linux**: Open terminal, run `chmod +x start.sh node` and then `./start.sh`.
4. Your browser will automatically open (`http://localhost:3001`).

### First Login

| Username | Password |
|---|---|
| `admin` | `password` |

> ⚠️ **Security Notice**: Please change your password from the **Settings → Account Settings** screen immediately after your first login.

## 📋 Key Features

### 🔬 Experiment Management
- **Experiment Types** — Custom register experiment types like Western Blot, RT-qPCR, etc.
- **Step Definition** — Define the steps (procedures) for each experiment with time estimates. Supports overnight steps.
- **Block Configuration** — Manage a set of steps performed on a single day as a "block".
- **Protocol Creation** — Combine blocks to build multi-day experimental protocols.
- **Sub-protocols** — Manage and reference reusable operation procedures and reagent tables independently.
- **In-Advance Messages** — Define and set reminders for preparation tasks before executing steps.

### 📅 Calendar & Schedule
- **Calendar Views** — Four view types: Month, Week, Day, and Agenda.
- **Experiment Scheduling** — Automatically arrange your schedule just by selecting a protocol and a start date.
- **Holiday Management** — Register holidays to automatically reflect them in schedule adjustments.
- **Event Registration** — Manage non-experiment events (seminars, meetings, etc.).
- **Drag & Reschedule** — Easily change dates and automatically readjust schedules by dragging and dropping blocks.

### ✅ Routine Work
- **Recurring Task Management** — Register daily or specific day-of-week routines.
- **Timeframe Specification** — Set start and end dates for temporary routines.
- **Checklists** — Record completion with a single click from the Dashboard.

### 🎯 Milestones & Priority Tree
- **Goal Management** — Set research goals with deadlines, subtasks, and qualitative/quantitative/count data tracking with instant optimistic UI updates.
- **Compact Drag-and-Drop Priority Tree (`NOW / NEXT / LATER / IDEAS`)** — View all tasks and subtasks as clean title-only blocks (click any block to expand details) and freely reorder priority within or across tiers via **elevated tactile drag-and-drop** (lifted floating drag card, recessed origin socket, glowing insertion rails, landing settle animation, and accurate promote/demote notifications).
- **Progress Bars** — Real-time display of completion rates on the Dashboard.

### 📦 Inventory & Excel-Like Custom Databases
- **Reagents & Supplies** — Register name, category, supplier, catalog number, minimum stock alerts, and experiment consumption links.
- **Excel-Like Custom Database Manager** — Manage scattered lab spreadsheets (Primers, Plasmids, Cell Lines, Antibodies, Strains, Samples, etc.) in a unified spreadsheet grid (50 default rows, expandable in +50 row increments) without unwanted automatic date conversion, complete with **unsaved-changes leave protection**.
- **Excel-Style Bottom-Right Drag-Fill Handle & Smart Series Selector** — Drag from the bottom-right corner of any selected cell vertically or horizontally to copy or auto-fill series; for values containing multiple numbers (e.g., `P-2026-001`, `Box1-A01`), choose **plain copy** or pick **which exact number segment to increment** with customizable step (`+1`, `-1`, `+2`, `+5`, `+10`, custom), zero-padding preservation (`001 → 002`), and true calendar series for Date columns.
- **Search-Centered Database Organizer** — Collapsible left organizer sidebar with live **cross-database search** across DB names, folders, memos, column headers, and **cell contents across all databases** (with clickable matching-row previews that jump straight to the row), plus folder grouping, pinning, quick view-mode filters, sorting, and inline bottom-tab filtering.
- **Typed Columns & Right-Click Categories** — Right-click any column header to assign value categories (Text, Number, Count Radio Button, Date, DNA Sequence, Dropdown, Tags), import/export CSV/Excel, and filter records effortlessly.
- **Per-Database Freezer Box & Well-Plate Visual Map** — Switch each custom database independently between the Excel-style sheet and an interactive visual grid (persisted per database) supporting **9×9 / 10×10 cryoboxes**, **96-well (8×12) / 384-well (16×24) plates**, and custom `R×C` dimensions, with multi-box tabs, categorical color-coding, drag-and-drop tube relocation, quick assignment of unplaced tubes, and printable SVG/PNG lid maps.
- **Filtered Table Insertion** — Multi-stage filter extraction (`Project` → `Purpose` → drop unwanted columns/rows → **Insert**) to embed clean Markdown/HTML tables directly into Lab Notebooks, Research Documents, and the Paper Editor.

### 📝 Lab Notebook, Documents & Paper Editor (Manuscript Studio)
- **Dedicated Routes** — Separate URLs for Lab Notebook & Research Documents (`/notebook/documents`) and Paper Editor (`/notebook/papereditor`).
- **Markdown, Code Blocks & LaTeX Editor** — Dual-mode editor with properly styled fenced code blocks, customizable table row × column insertion, and $\KaTeX$ math rendering.
- **Microscope TIFF Auto-Conversion & Image Editor** — Automatically converts 16-bit fluorescent microscopy `.tif`/`.tiff` files to editable `.png` on upload/drop/paste, with full pre-insertion cropping, 90° rotation, flipping, text labels, and experimental stamps (〇, ✕, Arrows, auto-incrementing Numbers).
- **Clean Paper Notebook Printout** — Optimized pagination and code-block rendering for pasting batch-printed notes cleanly into physical lab notebooks.
- **Manuscript Studio (Word-Like Paper Editor)** — Full rich-text academic manuscript editor featuring `.docx` upload/export, lightweight PDF export, **Word-editable LaTeX equation blocks & inline equations** (rendered live with KaTeX, auto-numbered `(1)` with `Eq. 1` cross-references, and exported as native Microsoft Word OMML `<m:oMath>` equations editable directly in Word), version snapshot history with visual diff & restore, Literature DB citation insertion & editing (Nature/Cell/APA/Vancouver styles + automatic bibliography, **preserving existing selections prioritized at the top** when editing inserted citations), independent manual section start points & hierarchy levels (L1–L4), selectable draft storage (Local or Google Drive), and **unsaved-changes leave protection**.
- **Local Markdown Storage** — Automatically saved as `.md` files in `data/notebooks/` and `data/documents/`, compatible with external editors like Obsidian and VSCode.

### 🧬 DNA / Protein Viewer & Analysis Studio (`/analysis/sequence`)
- **Benchling-Style Sequence Workbench** — Manage circular plasmids, linear DNA, and protein sequences organized into project folders.
- **Interactive Circular/Linear Map & Sequence Grid** — Export high-resolution SVG/PNG maps; perform direct in-place **Insert**, **Replace**, and **Delete** edits with automatic annotation coordinate shifting and multi-step **Undo**.
- **Restriction Enzymes & Dashed Cut Lines** — 65+ built-in enzymes (including Type IIS `BsaI`, `BbsI`, `BsmBI`) plus persistent custom enzyme registration, displaying both highlighted recognition sequences and Benchling/SnapGene-style stepped **dashed cut lines** across both strands, paired with a virtual agarose gel simulator.
- **3-Frame Directional & Auto Exon/CDS DNA Translation Annotations** — Create special translation annotations over any DNA selection displaying aligned codon-level amino acids across all 3 reading frames (`Fwd 5'→3'` / `Rev 3'→5'`), live frame toggles, and one-click amino acid copy. Importing genes from **Ensembl / Ensembl Plants** (Genomic, cDNA, CDS) or multi-exon **NCBI GenBank** `.gb` records automatically attaches **splice-phase-aware Exon/CDS translation annotations** that preserve exact reading frames and cumulative amino acid residue numbers across introns (with a toggle in the import panel plus a one-click **Translate Exons** button for existing CDS annotations).
- **Primer Design & Two-Way Inventory DB Sync** — Nearest-Neighbor Tm, GC clamp, hairpin/dimer checks, and two-way synchronization with Inventory Primer databases.
- **Bioinformatics Toolkit, Ensembl / Triticeae Search, Cross-Kingdom Homologs, GFF3 Export, NCBI GenBank & Live NCBI BLAST (`blastn` / `blastp` / `blastx`)** — 6-frame ORF finder, protein physicochemical properties & Kyte-Doolittle hydropathy plot, codon optimization (including *Arabidopsis thaliana* & *Triticum aestivum*), virtual PCR, *in silico* cloning (Golden Gate / Gibson / Restriction), pairwise alignment + `.ab1` Sanger chromatogram viewer, **live NCBI BLAST (`blastn`, auto-translated `blastp`, and `blastx`)** directly on any selected range or full spliced Exon/CDS translation annotation track (fast ClusteredNR / MegaBLAST defaults) with organism filtering and expandable pairwise alignments, Addgene URL / multi-file `.gb`/`.gbk`/`.fasta` import, **standards-compliant `.gff3` export** (chromosomal genomic coordinates with custom `seqid` override, official Ensembl multi-isoform GFF3, or local coordinates with optional `##FASTA`), direct **Ensembl + Ensembl Plants** retrieval (including bread wheat, tetraploid durum wheat cv. **Svevo**, wild emmer, ***Aegilops tauschii***, *Triticum urartu*, rye, barley, rice, maize, Arabidopsis, human, mouse, and yeast) via gene name/symbol/synonym (e.g., `REC8`, `KNL1`) or ID/URL with automatic isoform resolution and Exon/CDS/UTR/Promoter annotations, **Ensembl Compara + Pan-Taxonomic Compara Homologs** (Orthologs, Paralogs, Polyploid A/B/D Homoeologs, and automatic cross-kingdom plant↔animal/yeast bridging) with batch import, and **NCBI GenBank** search/import for non-Ensembl organisms (such as *Callitriche*).

### 🧭 Lightweight Local Genome Browser — IGV (`/analysis/genome`)
- **Zero-Upload Multi-GB Local Disk Streaming** — Powered by `igv.js` with LabFlow's local HTTP `206 Partial Content` Byte-Range streaming server, enabling instant, low-RAM browsing of multi-gigabyte local **FASTA** (`.fa`/`.fasta`/`.fa.gz`), **BAM / CRAM** alignments (with automatic `.bai`, `.crai`, and **`.csi` detection for >512 Mb wheat chromosomes**), **VCF / VCF.gz** (`.tbi`/`.csi`), **GFF3 / GTF**, **BED**, **BigWig**, and **BedGraph** files directly from disk—or via zero-copy drag-and-drop, alongside self-contained online reference presets (`TAIR10`, `hg38`, `mm39`, `sacCer3`).
- **Local Genome GFF3 Generation (Liftoff-Style Exon-to-FASTA Mapper) & Parallel GFF3 Tracks** — Map genes from your LabFlow DNA Viewer library or directly from Ensembl IDs onto any local cultivar/custom assembly FASTA via low-RAM streaming 15-mer scanning, SNP/indel-tolerant semi-global exon alignment, canonical `GT-AG` splice-site refinement, exact CDS phase (`0/1/2`), and ORF integrity checks (`Intact ORF` / `Frameshift` / `Premature Stop`). Save generated `.gff3` files under custom filenames (`Save As`) and display/persist **multiple GFF3 tracks in parallel** with automatic color differentiation and per-track filtering.
- **Automatic Streaming `.fai` Indexing, GFF3→BAM Consensus (with 5'/3' Flanks) & Saved Workspaces** — Automatically generates samtools-compatible `.fai` indexes for unindexed local FASTAs, supports 1-click GFF3 feature jumping and **select-all GFF3 region(s) → BAM Consensus sequence generation** (pure Node.js `@gmod/bam` CIGAR pileup supporting `.bai`/`.csi`, Spliced Exon/CDS vs Genomic modes, **strand-aware 5' upstream & 3' downstream flanking regions**, heterozygous IUPAC codes, majority Indels, RNA-seq `N` splice skips, `-` strand reverse-complement, and variant diff tables), locus bookmarks, persistent workspace sessions in SQLite, a 1-click built-in demo genome, and direct LabFlow links: **send consensus or displayed loci straight to DNA / Protein Viewer** (with Exon/CDS/Flank & translation annotations), run **NCBI BLAST (`blastn` / `blastp` / `blastx`)**, or insert **SVG / PNG snapshots** into today's Lab Notebook.

### 📊 Slides & Figures: Bio-Illustration + Graph & Statistical Studio (`/analysis/slides`)
- **Integrated Slide Canvas & Graph Studio** — Switch seamlessly between the 16:9 BioRender-style Slide Canvas (`.pptx` export) and the publication-grade **Graph & Stats Studio**, inserting finished charts directly onto the active slide or today's Lab Notebook in one click.
- **Built-In Statistical Tests & RT-qPCR $\Delta\Delta C_t$** — Pure client-side Welch's/Student's/Paired *t*-tests, Mann-Whitney *U*, One-way ANOVA + **Tukey-Kramer HSD with automatic Compact Letter Display (`a`, `b`, `ab`, `c`)**, Dunnett/Holm multiple comparisons (`*`, `**`, `***`, `n.s.`), linear regression ($R^2$, $p$), and an **RT-qPCR $\Delta\Delta C_t$** fold-change pipeline across Bar+Jitter, Box+Jitter, Line, and Scatter plots (vector SVG & 300-DPI PNG export).

### 🔍 Global Command Palette (`Ctrl + K` / `Cmd + K`)
- **Instant Cross-App, Subsequence & Deep-Link Search** — Search from anywhere across pages, Lab Notebooks, Research Documents, Manuscripts, Literature, Reagents, Custom Database rows, Protocols, Milestones, and DNA/Protein sequences—including **Forward and Reverse-Complement nucleotide/peptide subsequence matching** across all plasmids and primers with exact coordinate hits, **direct paper detail/PDF modal opening** when jumping to Literature results, and **direct database & row jumping** for Custom Databases.

### 🤖 Gemini AI Research Assistant
- **Integrated AI Support** — Powered by the official `@google/genai` SDK (Interactions API with `store: false` so unpublished research data is not retained server-side).
- **Cross-App Workflows** — Academic English proofreading, simulated peer review, and section drafting in Manuscript Studio; experiment note structuring in Notebook/Documents; structured paper summaries in Literature; cloning/primer/mutagenesis strategy consultation in DNA/Protein Viewer.
- **Easy Setup** — Includes a step-by-step Google AI Studio API key guide and connection test in **Settings**, with keys stored strictly on the local server.

### 📚 Literature Management & 🤝 Team Sharing
- **Literature Database** — Track research articles, preprints, read status (Abstract/Body), BibTeX/RIS import, and DOI metadata auto-fetching.
- **Team Cloud Sharing (Supabase)** — Share and sync experiment types, protocols, literature, and research documents with lab members.
- **Automated Dependency Sharing** — Automatically shares and re-links associated experiment types and literature when sharing research documents.

### 🗳️ Polls & Password-Protected External Scheduling (tonton Alternative)
- **Time-Slot Schedule Matrix** — Adjust meeting dates in 15, 30, or 60-minute increments using drag-to-paint brushes (`◎ Preferred`, `◯ Available`, `△ Tentative`, `✕ Unavailable`) and daily batch availability selectors.
- **Password-Protected External Sharing (GitHub Pages Ready)** — Publish schedule polls with an event password (verified server-side via Supabase PostgreSQL `pgcrypto` RPCs) so external collaborators can respond simply by entering their name without needing a LabFlow account.
- **Standalone Web Mode & Re-editing** — Create new password-protected schedule polls directly from the standalone web page (`npm run build:public-polls`), click any existing respondent name to load and re-edit responses, leave comments, and view automatic Best Time Slot rankings.
- **Optional Site-Wide Passcode Lock** — Restrict access to the standalone web tool itself with a site-wide passcode in addition to per-event passwords.

### ⚙️ Themes, Seasonal Icons & Other Features
- **8 Visual Themes** — Light, Dark, System, **Forest** (green & warm brown), **Dreamy** (pastel sky blue & pink), **Metallic** (futuristic brushed steel & cobalt blue), **Cheddar Cheese** (vibrant yellow & amber), and **Precious Purple** (deep dark plum & regal amethyst).
- **10 Seasonal Event Icons & Responsive UX (Doherty Threshold)** — The LabFlow flask icon and browser favicon automatically dress up for seasonal events (New Year, Valentine's Day, Sakura, Rainy Season/Hydrangea & Snail, Tanabata, Harvest Moon, Nobel Prize Announcement Week, Halloween, Autumn Leaves, and Christmas) with live preview & toggle in Settings, alongside route chunk prefetching on sidebar hover, structured skeleton loaders, optimistic UI updates, and an automatically synced version badge.
- **Bilingual Interface** — Complete English and Japanese UI switching.
- **Data Backup** — One-click backup for the SQLite database.
- **Automatic Updates** — One-click update to the latest version from GitHub Releases.
- **Dashboard Quick Links** — Manage frequently used links (e.g., Google Sheets) and open them in-app.

## 🏗️ Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19 + Vite 6 + TypeScript |
| Backend | Express 5 (Node.js) |
| Database | SQLite (better-sqlite3) |
| Calendar | react-big-calendar + date-fns |
| Editors | @uiw/react-md-editor + TipTap + mammoth/docx |
| AI | Google Gemini API (@google/genai) |
| Genomics | igv.js + @gmod/bam + @gmod/tabix |
| i18n | react-i18next |

## 📁 Project Structure

```
labflow/
├── src/                    # Frontend (React)
│   ├── pages/              # Screen components
│   ├── api/                # API client
│   ├── i18n/               # Internationalization
│   └── App.tsx             # Routing & Layout
├── server/                 # Backend (Express)
│   ├── db/                 # Database schema & initialization
│   ├── routes/             # API routes
│   ├── utils/              # Local genome mapper & helpers
│   └── index.ts            # Server entry point
├── data/                   # User data (ignored by Git)
│   ├── labflow.db          # SQLite database
│   ├── notebooks/          # Markdown notebooks
│   ├── documents/          # Markdown research documents
│   ├── notebook_images/    # Embedded images
│   └── literature_files/   # Attached PDF files
├── scripts/                # Build & Release scripts
└── package.json
```

## 🛠️ Development Setup

### Prerequisites
- Node.js 20 or higher
- npm

### Instructions

```bash
# Clone the repository
git clone https://github.com/botsukosei777/LabFlow.git
cd LabFlow

# Install dependencies
npm install

# Start development server (Frontend + Backend)
npm run dev
```

Frontend: `http://localhost:5173`  
Backend API: `http://localhost:3001/api`

### Release Build

```bash
# Generate a portable distribution package (ZIP)
npm run build:release
```

## 📄 License

This project is licensed under the [Business Source License 1.1 (BSL-1.1)](./LICENSE).

- ✅ **Personal & Academic Use**: Free to use and modify.
- ✅ **Source Code Viewing & Learning**: Free to view.
- ❌ **Commercial Use**: Requires a separate license for commercial purposes.
- 🔄 **Change Date (2030-07-29)**: Automatically transitions to the Apache License 2.0 after this date.

Please refer to the [LICENSE](./LICENSE) file for more details.

## 📮 Contact & Support

For bug reports or feature requests, please use the [Issues](../../issues) page.
