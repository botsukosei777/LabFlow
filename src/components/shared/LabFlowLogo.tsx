import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  buildSeasonalFaviconSvg,
  getSeasonalIconMode,
  resolveActiveSeasonalEvent,
  SEASONAL_EVENTS,
  SEASONAL_ICON_CHANGE_EVENT,
  type SeasonalEventId,
  type SeasonalEventInfo,
  type SeasonalIconMode,
} from '../../utils/seasonalEvent';

/**
 * React hook returning the currently active seasonal event (respecting user mode & live updates).
 */
export function useSeasonalEvent(): {
  event: SeasonalEventInfo;
  mode: SeasonalIconMode;
} {
  const [mode, setMode] = useState<SeasonalIconMode>(() => getSeasonalIconMode());

  useEffect(() => {
    const onChange = () => setMode(getSeasonalIconMode());
    window.addEventListener(SEASONAL_ICON_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener(SEASONAL_ICON_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);

  const event = resolveActiveSeasonalEvent(mode);
  return { event, mode };
}

/**
 * Updates <link rel="icon"> to reflect the active seasonal icon (or default favicon).
 */
export function useSeasonalFavicon(eventId: SeasonalEventId): void {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    if (eventId === 'default') {
      link.href = '/favicon.svg';
      return;
    }
    const svg = buildSeasonalFaviconSvg(eventId);
    link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [eventId]);
}

interface LabFlowLogoSvgProps {
  eventId?: SeasonalEventId;
  size?: number;
  className?: string;
}

/**
 * Crisp LabFlow beaker/flask icon with subtle, playful seasonal decorations
 * (Halloween witch hat + glowing potion, Christmas Santa hat + snow, New Year kagami-mochi,
 * Sakura petals, Valentine hearts, Tanabata star, Tsukimi harvest moon).
 */
export const LabFlowLogoSvg: React.FC<LabFlowLogoSvgProps> = ({
  eventId = 'default',
  size = 24,
  className = '',
}) => {
  // Base beaker body (shifted slightly down when wearing a festive hat/topper)
  const hasTopper = eventId !== 'default';
  const yShift = hasTopper ? 1.5 : 0;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`labflow-logo-svg ${className}`}
      aria-hidden="true"
    >
      {/* Subtle event backdrop accents */}
      {eventId === 'new_year' && (
        <>
          {/* Rising sun halo */}
          <circle cx="14" cy="14" r="9.5" fill="#FDE047" fillOpacity="0.22" />
          <path d="M5 9.5L7.2 10.7M23 9.5L20.8 10.7" stroke="#FDE047" strokeWidth="1.2" strokeLinecap="round" strokeOpacity="0.85" />
        </>
      )}

      {eventId === 'tsuyu' && (
        <>
          {/* Gentle diagonal raindrops */}
          <path
            d="M5.6 3.2L4.7 5.4M9.1 2.2L8.3 4.2M22.5 3.6L21.6 5.8M23.8 8.2L23.0 10.2"
            stroke="#BAE6FD"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeOpacity="0.9"
          />
        </>
      )}

      {eventId === 'nobel' && (
        <>
          {/* Prestigious golden halo + laurel sparkle */}
          <circle cx="14" cy="10" r="8.5" fill="#FDE047" fillOpacity="0.16" />
          <path
            d="M5.2 8.8L6.2 7.8M6.2 8.8L5.2 7.8M22.2 6.8L23.2 5.8M23.2 6.8L22.2 5.8"
            stroke="#FDE047"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </>
      )}

      {eventId === 'autumn' && (
        <>
          {/* Drifting tiny golden autumn leaves */}
          <ellipse cx="5.8" cy="10.2" rx="1.6" ry="0.95" transform="rotate(-30 5.8 10.2)" fill="#FDBA74" />
          <ellipse cx="22.4" cy="11.6" rx="1.5" ry="0.9" transform="rotate(28 22.4 11.6)" fill="#FDE047" />
        </>
      )}

      {eventId === 'tsukimi' && (
        <>
          {/* Full Harvest Moon */}
          <circle cx="20.5" cy="6.8" r="3.4" fill="#FDE047" />
          <circle cx="6.2" cy="7.5" r="0.9" fill="#FEF08A" fillOpacity="0.85" />
          <circle cx="9.2" cy="4.8" r="0.65" fill="#FFFFFF" fillOpacity="0.75" />
        </>
      )}

      {eventId === 'tanabata' && (
        <>
          <circle cx="6" cy="7.5" r="0.9" fill="#FDE047" />
          <circle cx="22.5" cy="9.5" r="0.85" fill="#BAE6FD" />
          <circle cx="20.5" cy="4.5" r="0.65" fill="#FFFFFF" />
        </>
      )}

      {/* Beaker liquid fill (seasonal color) */}
      <g transform={`translate(0, ${yShift})`}>
        {eventId === 'default' && (
          <path
            d="M8.2 17.2H19.8L21.5 20.9C21.8 21.5 21.35 22.2 20.65 22.2H7.35C6.65 22.2 6.2 21.5 6.5 20.9L8.2 17.2Z"
            fill="currentColor"
            fillOpacity="0.26"
          />
        )}
        {eventId === 'halloween' && (
          <>
            {/* Glowing pumpkin-orange potion + tiny Jack-o'-lantern eyes */}
            <path
              d="M7.9 16.5H20.1L21.7 20.8C22 21.5 21.5 22.2 20.75 22.2H7.25C6.5 22.2 6 21.5 6.3 20.8L7.9 16.5Z"
              fill="#FB923C"
              fillOpacity="0.9"
            />
            <polygon points="10.8,18.2 12.1,19.7 9.6,19.7" fill="#1E1B4B" />
            <polygon points="17.2,18.2 18.4,19.7 15.9,19.7" fill="#1E1B4B" />
            <path d="M11 20.9L12.3 20.3L13.6 21L15 20.3L16.4 20.9" stroke="#1E1B4B" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="22.5" cy="14" r="1.1" fill="#C084FC" />
            <circle cx="5.4" cy="13.2" r="0.85" fill="#FDBA74" />
          </>
        )}
        {eventId === 'christmas' && (
          <>
            {/* Festive emerald liquid + golden star bubble */}
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#4ADE80"
              fillOpacity="0.88"
            />
            <circle cx="11.5" cy="19.8" r="1" fill="#FEF08A" />
            <circle cx="16.4" cy="19.1" r="0.95" fill="#FCA5A5" />
            {/* Tiny snowflakes */}
            <circle cx="5.2" cy="12.4" r="0.95" fill="#FFFFFF" fillOpacity="0.9" />
            <circle cx="23.2" cy="13.6" r="0.85" fill="#FFFFFF" fillOpacity="0.85" />
          </>
        )}
        {eventId === 'new_year' && (
          <>
            {/* Festive gold liquid */}
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#FACC15"
              fillOpacity="0.88"
            />
            <circle cx="12" cy="19.5" r="0.85" fill="#FFFBEB" />
            <circle cx="16.2" cy="19.9" r="0.7" fill="#FFFBEB" />
          </>
        )}
        {eventId === 'sakura' && (
          <>
            {/* Soft sakura pink liquid */}
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#FBCFE8"
              fillOpacity="0.85"
            />
            {/* Floating sakura petals */}
            <ellipse cx="6" cy="12.5" rx="1.6" ry="1" transform="rotate(-25 6 12.5)" fill="#FFF1F2" />
            <ellipse cx="22.4" cy="11.5" rx="1.5" ry="0.95" transform="rotate(30 22.4 11.5)" fill="#FCE7F3" />
          </>
        )}
        {eventId === 'valentine' && (
          <>
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#FDA4AF"
              fillOpacity="0.88"
            />
          </>
        )}
        {eventId === 'tanabata' && (
          <>
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#38BDF8"
              fillOpacity="0.85"
            />
            <circle cx="11.5" cy="19.6" r="0.85" fill="#FDE047" />
            <circle cx="16.3" cy="19.2" r="0.7" fill="#FFFFFF" />
          </>
        )}
        {eventId === 'tsuyu' && (
          <>
            {/* Rainy hydrangea-blue liquid + tiny droplets */}
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#93C5FD"
              fillOpacity="0.88"
            />
            <circle cx="11.6" cy="19.5" r="0.85" fill="#E0E7FF" />
            <circle cx="16.4" cy="19.8" r="0.7" fill="#C4B5FD" />
            {/* Cute miniature snail perched beside the flask */}
            <g transform="translate(17.5, 13.8)">
              <ellipse cx="2.6" cy="2.1" rx="2.6" ry="0.95" fill="#FDE68A" />
              <circle cx="2.0" cy="1.1" r="1.55" fill="#C084FC" stroke="#FFFFFF" strokeWidth="0.55" />
              <path d="M2.0 1.1C2.3 0.8 2.6 1.2 2.2 1.5C1.7 1.7 1.3 1.1 1.7 0.6" stroke="#FEF08A" strokeWidth="0.45" strokeLinecap="round" fill="none" />
              <path d="M4.6 1.5L5.3 0.5M4.9 1.7L5.8 1.2" stroke="#FDE68A" strokeWidth="0.55" strokeLinecap="round" />
            </g>
          </>
        )}
        {eventId === 'nobel' && (
          <>
            {/* Radiant golden-amber Nobel liquid */}
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#FACC15"
              fillOpacity="0.9"
            />
            <circle cx="11.5" cy="19.6" r="0.9" fill="#FFFBEB" />
            <circle cx="15.8" cy="19.1" r="0.75" fill="#FEF08A" />
          </>
        )}
        {eventId === 'autumn' && (
          <>
            {/* Warm maple-vermilion liquid */}
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#F97316"
              fillOpacity="0.9"
            />
            <circle cx="11.8" cy="19.6" r="0.85" fill="#FDE68A" />
            <circle cx="16.2" cy="19.2" r="0.75" fill="#FCA5A5" />
          </>
        )}
        {eventId === 'tsukimi' && (
          <>
            <path
              d="M8.1 16.8H19.9L21.6 20.8C21.9 21.5 21.45 22.2 20.7 22.2H7.3C6.55 22.2 6.1 21.5 6.4 20.8L8.1 16.8Z"
              fill="#FDE047"
              fillOpacity="0.82"
            />
            {/* Tiny dango dots inside */}
            <circle cx="14" cy="18.3" r="0.9" fill="#FFFBEB" />
            <circle cx="12.7" cy="20.1" r="0.9" fill="#FFFBEB" />
            <circle cx="15.3" cy="20.1" r="0.9" fill="#FFFBEB" />
          </>
        )}

        {/* Core LabFlow Flask Outline */}
        <path
          d="M11 7.5V12.2C11 12.6 10.9 13 10.7 13.35L6.25 20.85C5.85 21.55 6.35 22.4 7.15 22.4H20.85C21.65 22.4 22.15 21.55 21.75 20.85L17.3 13.35C17.1 13 17 12.6 17 12.2V7.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Flask rim */}
        <path
          d="M9.6 7.5H18.4"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        {/* Meniscus line */}
        <path
          d="M8.2 16.9H19.8"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeOpacity="0.85"
        />
      </g>

      {/* ─── Seasonal Toppers above flask rim ─── */}

      {/* HALLOWEEN: Tilted Witch Hat */}
      {eventId === 'halloween' && (
        <g>
          <path
            d="M7.2 9.4C10.8 7.8 16.8 7.6 20.8 9.2"
            stroke="#A855F7"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M10.2 8.7L14.2 1.8L18.1 8.6Z"
            fill="#1E1B4B"
            stroke="#FDE047"
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          <path d="M11.3 7.3H17.1" stroke="#F97316" strokeWidth="1.3" strokeLinecap="round" />
        </g>
      )}

      {/* CHRISTMAS: Santa Hat with fluffy white brim & pom-pom */}
      {eventId === 'christmas' && (
        <g>
          <path
            d="M9.8 8.8C10.4 4.2 15.6 2.5 19.8 5.2L17.9 8.8Z"
            fill="#EF4444"
            stroke="#FFFFFF"
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          <rect x="8.8" y="7.7" width="10.2" height="2.4" rx="1.2" fill="#FFFFFF" />
          <circle cx="20.6" cy="5.7" r="1.7" fill="#FFFFFF" />
        </g>
      )}

      {/* NEW YEAR: Kagami-mochi & Mikan */}
      {eventId === 'new_year' && (
        <g>
          <ellipse cx="14" cy="8.2" rx="4.4" ry="1.8" fill="#FFFFFF" stroke="#FEE2E2" strokeWidth="0.6" />
          <ellipse cx="14" cy="6.1" rx="3.1" ry="1.45" fill="#FFFFFF" />
          <circle cx="14" cy="3.8" r="1.55" fill="#F97316" />
          <path d="M14.2 2.3L15.8 1.5" stroke="#4ADE80" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      )}

      {/* SAKURA: 5-petal Cherry Blossom hovering above rim */}
      {eventId === 'sakura' && (
        <g transform="translate(14, 5.4)">
          {[0, 72, 144, 216, 288].map(deg => (
            <ellipse
              key={deg}
              cx="0"
              cy="-2.1"
              rx="1.25"
              ry="1.85"
              transform={`rotate(${deg})`}
              fill="#FFF1F2"
            />
          ))}
          <circle cx="0" cy="0" r="1.05" fill="#FDE047" />
        </g>
      )}

      {/* VALENTINE: Rising Hearts */}
      {eventId === 'valentine' && (
        <g>
          <path
            d="M14 8.6C14 8.6 10.6 6.3 10.6 4.5A1.8 1.8 0 0 1 14 4.1A1.8 1.8 0 0 1 17.4 4.5C17.4 6.3 14 8.6 14 8.6Z"
            fill="#FFF1F2"
          />
          <path
            d="M19.8 6.4C19.8 6.4 18.2 5.3 18.2 4.5A0.85 0.85 0 0 1 19.8 4.3A0.85 0.85 0 0 1 21.4 4.5C21.4 5.3 19.8 6.4 19.8 6.4Z"
            fill="#FDE68A"
          />
        </g>
      )}

      {/* TANABATA: Bright Golden Star */}
      {eventId === 'tanabata' && (
        <polygon
          points="14,1.6 15.2,4.4 18.2,4.7 15.9,6.6 16.6,9.5 14,7.9 11.4,9.5 12.1,6.6 9.8,4.7 12.8,4.4"
          fill="#FDE047"
          stroke="#FFFBEB"
          strokeWidth="0.5"
          strokeLinejoin="round"
        />
      )}

      {/* TSUYU: Hydrangea (紫陽花) blossom cluster + leaf */}
      {eventId === 'tsuyu' && (
        <g>
          {/* Green hydrangea leaves behind cluster */}
          <ellipse cx="9.6" cy="8.2" rx="2.2" ry="1.15" transform="rotate(-20 9.6 8.2)" fill="#4ADE80" />
          <ellipse cx="18.4" cy="8.2" rx="2.2" ry="1.15" transform="rotate(20 18.4 8.2)" fill="#4ADE80" />
          {/* 4-floret hydrangea cluster */}
          <circle cx="11.7" cy="6.7" r="1.9" fill="#C4B5FD" />
          <circle cx="16.3" cy="6.7" r="1.9" fill="#93C5FD" />
          <circle cx="14.0" cy="4.8" r="2.05" fill="#A5B4FC" />
          <circle cx="14.0" cy="7.5" r="1.8" fill="#DDD6FE" />
          {/* Tiny center dots */}
          <circle cx="11.7" cy="6.7" r="0.45" fill="#FFFFFF" />
          <circle cx="16.3" cy="6.7" r="0.45" fill="#FFFFFF" />
          <circle cx="14.0" cy="4.8" r="0.5" fill="#FEF08A" />
          <circle cx="14.0" cy="7.5" r="0.45" fill="#FFFFFF" />
        </g>
      )}

      {/* NOBEL WEEK: Gold Medal with blue/crimson ribbon & laurel shimmer */}
      {eventId === 'nobel' && (
        <g>
          {/* Award ribbons */}
          <path d="M11.6 9.1L9.6 3.5L13.1 4.4L14 9.1Z" fill="#60A5FA" />
          <path d="M16.4 9.1L18.4 3.5L14.9 4.4L14 9.1Z" fill="#F87171" />
          {/* Gold Nobel Medal */}
          <circle cx="14" cy="5.6" r="3.45" fill="#FACC15" stroke="#FEF08A" strokeWidth="0.95" />
          <circle cx="14" cy="5.6" r="2.25" fill="none" stroke="#B45309" strokeWidth="0.6" strokeDasharray="1.2 0.8" />
          {/* Stylized star emblem inside medal */}
          <polygon
            points="14,3.8 14.55,5.0 15.85,5.15 14.85,6.0 15.15,7.25 14,6.55 12.85,7.25 13.15,6.0 12.15,5.15 13.45,5.0"
            fill="#92400E"
          />
        </g>
      )}

      {/* AUTUMN: Vivid Crimson & Gold Maple Leaf (紅葉) */}
      {eventId === 'autumn' && (
        <g>
          <path
            d="M14 1.6L15.1 4.7L18.3 3.8L16.3 6.3L18.8 7.8L15.3 7.9L14.5 9.5H13.5L12.7 7.9L9.2 7.8L11.7 6.3L9.7 3.8L12.9 4.7Z"
            fill="#EF4444"
            stroke="#FDE68A"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          <path d="M14 4.1V8.6M14 6.5L16.3 5.5M14 6.5L11.7 5.5" stroke="#FDE68A" strokeWidth="0.55" strokeLinecap="round" />
        </g>
      )}

      {/* TSUKIMI: Cute Bunny Ears peeking from rim */}
      {eventId === 'tsukimi' && (
        <g>
          <ellipse cx="12.2" cy="5.7" rx="1.15" ry="2.8" transform="rotate(-10 12.2 5.7)" fill="#FFFFFF" />
          <ellipse cx="15.8" cy="5.7" rx="1.15" ry="2.8" transform="rotate(10 15.8 5.7)" fill="#FFFFFF" />
          <ellipse cx="12.2" cy="5.9" rx="0.45" ry="1.4" transform="rotate(-10 12.2 5.9)" fill="#F9A8D4" />
          <ellipse cx="15.8" cy="5.9" rx="0.45" ry="1.4" transform="rotate(10 15.8 5.9)" fill="#F9A8D4" />
        </g>
      )}
    </svg>
  );
};

interface LabFlowLogoBadgeProps {
  size?: 'sm' | 'lg';
  overrideEventId?: SeasonalEventId;
  className?: string;
}

/**
 * Drop-in badge wrapper used in Sidebar, Login, and Register.
 * Automatically picks up the active seasonal event & syncs the browser tab favicon.
 */
export const LabFlowLogoBadge: React.FC<LabFlowLogoBadgeProps> = ({
  size = 'sm',
  overrideEventId,
  className = '',
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { event: liveEvent } = useSeasonalEvent();
  const activeEvent = overrideEventId ? SEASONAL_EVENTS[overrideEventId] : liveEvent;
  const isSeasonal = activeEvent.id !== 'default';
  const greetingText = isEn ? activeEvent.greetingEn : activeEvent.greetingJa;

  // Sync browser tab favicon when used as the live app badge
  useSeasonalFavicon(overrideEventId ? liveEvent.id : activeEvent.id);

  if (size === 'lg') {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-2xl transition-all ${className}`}
        style={{
          width: 60,
          height: 60,
          background: isSeasonal
            ? activeEvent.badgeBackground
            : 'linear-gradient(145deg, var(--color-primary, #0D9488), #0F766E)',
          boxShadow: isSeasonal
            ? activeEvent.badgeRing
            : '0 6px 18px rgba(13, 148, 136, 0.28)',
          color: '#FFFFFF',
        }}
        title={greetingText}
      >
        <LabFlowLogoSvg eventId={activeEvent.id} size={40} />
      </div>
    );
  }

  return (
    <div
      className={`sidebar-logo ${className}`}
      style={
        isSeasonal
          ? {
              background: activeEvent.badgeBackground,
              boxShadow: activeEvent.badgeRing,
            }
          : undefined
      }
      title={greetingText}
    >
      <LabFlowLogoSvg eventId={activeEvent.id} size={24} />
    </div>
  );
};
