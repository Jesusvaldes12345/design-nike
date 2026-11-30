// Everything the landing page's exploded view needs to know about the shoe, in one place.
//
// The shoe is public/models/af1_black.glb (all-black AF1, 22 meshes grouped by a `group` extra).
// The stage scales it to length 1 and centres it, so offsets and camera targets are in MODEL units:
//   [toe, up, lateral]  (+toe = towards the toe, +up = up, +lateral = out of the lateral side)
// The offsets are the export's own explode offsets (scene_manifest.json), divided by its length (3.5).
// Group ids: laces, eyestay, tongue, heel, quarter, swoosh_lateral, swoosh_medial, toe_cap, midsole,
// outsole, plus upper_base and inner_sock, which never move.

export const MODEL_URL = 'public/models/af1_black.glb';

/* Each chapter is one scroll section. Chapter 0 is the hero (the complete shoe).
 * A layer chapter separates its `parts` by their offsets as its section scrolls in; earlier layers stay out.
 * `camera`: yaw (deg, 0 = looking at the lateral side, + swings toward the heel), pitch (deg, + from above),
 *           fit (radius kept in frame, model units), target ([toe, up, lateral] from the shoe's centre).
 * `side`: which side of the screen the copy sits on (desktop); the shoe is shifted to the other side.
 * `label`: the group the overview label points at (defaults to the chapter's first part). */
export const CHAPTERS = [
  {
    id: 'hero',
    camera: { yaw: 0, pitch: 8, fit: 0.84, target: [0, 0, 0] },
  },
  {
    id: 'laces', side: 'left',
    parts: { laces: [0, 0.44, 0], eyestay: [0, 0.17, 0] },
    camera: { yaw: 28, pitch: 26, fit: 0.81, target: [0.05, 0.12, 0] },
  },
  {
    id: 'strap', side: 'right',
    parts: { heel: [-0.29, 0.11, 0], quarter: [-0.13, 0.09, 0] },
    camera: { yaw: 48, pitch: 18, fit: 0.90, target: [-0.08, 0.12, 0] },
  },
  {
    id: 'swoosh', side: 'left',
    parts: { swoosh_lateral: [0, 0.014, 0.24], swoosh_medial: [0, 0.014, -0.24] },
    camera: { yaw: -34, pitch: 14, fit: 0.95, target: [0, 0.08, 0] },
  },
  {
    id: 'upper', side: 'right', label: 'upper_base',
    parts: { toe_cap: [0.24, -0.03, 0] },     // the mudguard comes off; the upper itself is the anchor
    camera: { yaw: -18, pitch: 10, fit: 1.02, target: [0.02, 0.06, 0] },
  },
  {
    id: 'lining', side: 'left',
    parts: { tongue: [0.04, 0.3, 0] },
    camera: { yaw: 62, pitch: 22, fit: 1.05, target: [-0.04, 0.12, 0] },
  },
  {
    id: 'midsole', side: 'right',
    parts: { midsole: [0, -0.2, 0] },
    camera: { yaw: -26, pitch: -2, fit: 1.26, target: [0, 0.02, 0] },
  },
  {
    id: 'outsole', side: 'left',
    parts: { outsole: [0, -0.39, 0] },
    camera: { yaw: 14, pitch: -14, fit: 1.46, target: [0, -0.02, 0] },
  },
  {
    id: 'overview', side: 'none',    // every layer out, labelled
    camera: { yaw: -30, pitch: 12, fit: 1.34, target: [0, 0.02, 0] },
  },
  {
    id: 'assemble', side: 'none',    // everything goes back together
    reassemble: true,
    camera: { yaw: -40, pitch: 9, fit: 1.05, target: [0, 0, 0] },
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
