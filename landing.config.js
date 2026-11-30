// Everything the landing page's exploded view needs to know about the shoe, in one place.
//
// Units are the splat's own: shoe length = 1. Offsets and camera targets are in MODEL space:
//   [toe, up, lateral]  (+toe = towards the toe, +up = up, +lateral = out of the lateral side)
// landing's stage converts them to the file/display spaces itself.
//
// The part files come from:  LAYERS=layers node make_af1.mjs handheld.ply

export const MANIFEST_URL = 'layers/manifest.json';

/* Each chapter is one scroll section. Chapter 0 is the hero (the complete shoe).
 * A layer chapter separates its `parts` by `explode` as its section scrolls in; earlier layers stay out.
 * `camera`: yaw (deg, 0 = looking at the lateral side, + swings toward the heel), pitch (deg, + from above),
 *           fit (radius kept in frame, model units), target ([toe, up, lateral] from the shoe's centre).
 * `side`: which side of the screen the copy sits on (desktop); the shoe is shifted to the other side. */
export const CHAPTERS = [
  {
    id: 'hero',
    camera: { yaw: 0, pitch: 8, fit: 0.6, target: [0, 0, 0] },
  },
  {
    id: 'laces', side: 'left',
    parts: { laces: [0, 0.34, 0] },
    camera: { yaw: 28, pitch: 26, fit: 0.66, target: [0.05, 0.1, 0] },
  },
  {
    id: 'strap', side: 'right',
    parts: { strap: [-0.06, 0.2, 0] },
    camera: { yaw: 48, pitch: 18, fit: 0.7, target: [-0.04, 0.12, 0] },
  },
  {
    id: 'swoosh', side: 'left',
    parts: { 'swoosh-lateral': [0, 0, 0.22], 'swoosh-medial': [0, 0, -0.22] },
    camera: { yaw: -34, pitch: 14, fit: 0.72, target: [0, 0.08, 0] },
  },
  {
    id: 'upper', side: 'right',
    parts: {},                       // the upper is the anchor: everything else moves away from it
    camera: { yaw: -18, pitch: 10, fit: 0.78, target: [0, 0.06, 0] },
  },
  {
    id: 'lining', side: 'left',
    parts: { lining: [-0.16, 0.16, 0] },
    camera: { yaw: 62, pitch: 22, fit: 0.8, target: [-0.06, 0.1, 0] },
  },
  {
    id: 'midsole', side: 'right',
    parts: { midsole: [0, -0.2, 0] },
    camera: { yaw: -26, pitch: -2, fit: 0.9, target: [0, 0.02, 0] },
  },
  {
    id: 'outsole', side: 'left',
    parts: { outsole: [0, -0.38, 0] },
    camera: { yaw: 14, pitch: -14, fit: 1.02, target: [0, -0.02, 0] },
  },
  {
    id: 'overview', side: 'none',    // every layer out, labelled
    camera: { yaw: -30, pitch: 12, fit: 1.04, target: [0, 0, 0] },
  },
  {
    id: 'assemble', side: 'none',    // everything goes back together
    reassemble: true,
    camera: { yaw: -40, pitch: 9, fit: 0.86, target: [0, 0, 0] },
  },
];

/* Short labels for the overview chapter (one per layer chapter, pinned to its first part). */
export const LABELS = {
  laces: 'Laces',
  strap: 'Strap',
  swoosh: 'Swoosh',
  upper: 'Leather + GORE-TEX',
  lining: 'Lining + collar',
  midsole: 'Midsole + Air',
  outsole: 'Vibram® outsole',
};
