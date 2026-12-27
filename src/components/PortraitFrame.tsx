import { resolvePortraitRef, usePortraitUrl } from '../store/assets';
import { Entity, PortraitRef } from '../types/game';

interface PortraitFrameProps {
  entity: Pick<Entity, 'id' | 'name' | 'monogram' | 'accentColor' | 'portraitId' | 'portraitFit' | 'role' | 'isEnemy'>;
  /** Optional portrait overrides map from GameState so NPC/mob updates render instantly */
  overrides?: Record<string, PortraitRef>;
  /** 'stage' = tall JRPG portrait card frame; 'mini' = round ribbon/strip/tag badge */
  variant?: 'stage' | 'mini';
  /** 'cover' frames character busts cleanly from the top; 'contain' fits transparent monster sprites */
  fit?: 'cover' | 'contain';
  flipX?: boolean;
  className?: string;
}

/**
 * Reusable portrait component for Player, Companions, NPCs, and Monsters.
 * Automatically displays uploaded WebP portraits from the global asset vault,
 * and falls back cleanly to a styled monogram crest when none is uploaded.
 */
export function PortraitFrame({
  entity,
  overrides,
  variant = 'stage',
  fit,
  flipX = false,
  className = '',
}: PortraitFrameProps) {
  const resolved = resolvePortraitRef(entity, overrides);
  const portraitUrl = usePortraitUrl(resolved?.portraitId);
  const effectiveFit = fit ?? resolved?.fit ?? 'cover';

  if (variant === 'mini') {
    return (
      <div
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/25 shadow-inner ${className}`}
        style={{
          background: portraitUrl
            ? '#0f172a'
            : `radial-gradient(circle at 30% 25%, ${entity.accentColor}, #0f172a 135%)`,
        }}
      >
        {portraitUrl ? (
          <img
            src={portraitUrl}
            alt={entity.name}
            className={`h-full w-full ${effectiveFit === 'contain' ? 'object-contain p-[1px]' : 'object-cover object-top'}`}
            style={flipX ? { transform: 'scaleX(-1)' } : undefined}
          />
        ) : (
          <span className="font-bold tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
            {entity.monogram}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative w-full aspect-[4/5] overflow-hidden rounded-xl border border-white/15 shadow-inner ${className}`}
      style={{
        background: portraitUrl
          ? 'linear-gradient(180deg, rgba(15,23,42,0.5), rgba(2,6,23,0.92))'
          : `radial-gradient(circle at 50% 28%, ${entity.accentColor}55, #0c101a 78%)`,
      }}
    >
      {/* Subtle overhead JRPG rim light gradient */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-1/3 opacity-60"
        style={{
          background: `linear-gradient(180deg, ${entity.accentColor}40 0%, transparent 100%)`,
        }}
      />

      {portraitUrl ? (
        <img
          src={portraitUrl}
          alt={entity.name}
          className={`h-full w-full ${effectiveFit === 'contain' ? 'object-contain object-bottom p-1' : 'object-cover object-top'}`}
          style={flipX ? { transform: 'scaleX(-1)' } : undefined}
        />
      ) : (
        <div className="relative flex h-full w-full flex-col items-center justify-center">
          {/* Crest backdrop ring aligned cleanly in upper-center portrait zone */}
          <div
            className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/30 text-base font-black text-white shadow-lg"
            style={{
              background: `radial-gradient(circle at 30% 25%, ${entity.accentColor}, ${entity.accentColor}66 75%, #020617 120%)`,
              boxShadow: `0 0 18px ${entity.accentColor}66`,
            }}
          >
            {entity.monogram}
          </div>
          <span className="mt-1.5 rounded-full bg-black/45 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white/80">
            {entity.role}
          </span>
        </div>
      )}

      {/* Bottom dark scrim keeps text overlays crisp over bright uploaded portraits */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
    </div>
  );
}
