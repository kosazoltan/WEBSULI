import type { Achievement } from "@/lib/achievements";

/**
 * S13 / B6 — a futás új jelvényei az eredménykártya egységes sorában (mind a 7 játékban ugyanígy), olvasható méretben
 * (≥ 14 px). A Szökőár S9-es `tsunami-new-badges` listájának közös változata; a jobb felső `AchievementToast` az
 * eredményképernyő alatt nem jelenik meg (`useResultScreenOpen`), így nem lóg a kártya gombjaira.
 */
/**
 * E2E-GWP-ASTEROID: from this many new badges on, the row uses compact chips (icon + name) so the result card fits a
 * 390×844 phone (measured: 8 full rows pushed the buttons 16 px below the card).
 */
const COMPACT_BADGE_COUNT = 4;

export default function ResultBadges({ badges }: { badges: readonly Achievement[] }) {
  if (badges.length === 0) return null;
  const compact = badges.length >= COMPACT_BADGE_COUNT;
  return (
    <ul
      className={compact ? "game-result-badges game-result-badges-compact" : "game-result-badges"}
      data-testid="game-result-badges"
      data-compact={compact ? "true" : undefined}
      aria-label={badges.length > 1 ? "Új jelvények" : "Új jelvény"}
    >
      {badges.map((a) => (
        <li
          key={a.id}
          className="game-result-badge"
          data-testid={`game-result-badge-${a.id}`}
          aria-label={`Új jelvény: ${a.title} (+${a.points} pont)`}
        >
          <span aria-hidden="true">{a.icon}</span>
          {/* Alacsony fekvő nézetben és tömör módban (≥ 4 jelvény) a felirat és a pont elmarad (index.css), csak az ikon + név látszik. */}
          <span aria-hidden="true">
            <span className="game-result-badge-label">Új jelvény: </span>
            <strong>{a.title}</strong>
            <span className="game-result-badge-points"> (+{a.points} pont)</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
