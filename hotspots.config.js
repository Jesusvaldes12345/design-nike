// Inspect-mode hotspots and camera presets.
// Keys are the ids used in deep links: product.html#inspect=<id>
//
// position / normal: splat-local coordinates, i.e. the raw coordinates inside handheld.ply.
//   Open product.html?debug, open Inspect, click on the shoe: the console logs the position under
//   the cursor and the current camera pose, ready to paste here.
// camera: yaw / pitch in degrees, zoom × the auto-framed home distance; the camera also pans so
//   the hotspot sits in the middle of the view (focusAmount 0 = no pan, 1 = centred).
// The normal is used to hide a dot when it faces away from the camera.

export const SPLAT_URL = 'handheld.ply';

export const HOTSPOTS = {
  upper: {
    label: 'Full-grain leather upper',
    chip: 'Leather upper',
    text: 'Full-grain leather that’s durable and ages well, with a padded collar for support.',
    position: [-0.2, -0.255, 0.097],
    normal: [0.08, -0.19, 0.98],
    camera: { yaw: -18, pitch: 8, zoom: 0.9, focusAmount: 0.5 },
  },
  membrane: {
    label: 'GORE-TEX membrane',
    chip: 'GORE-TEX',
    text: 'Waterproof, windproof and breathable: keeps out rain, sleet and slush while your feet stay dry.',
    position: [0.36, -0.196, 0.0],
    normal: [0.3, -0.96, 0],
    camera: { yaw: 12, pitch: 48, zoom: 0.9, focusAmount: 0.5 },
  },
  air: {
    label: 'Nike Air unit',
    chip: 'Nike Air',
    text: 'An Air unit in the heel absorbs impact on hard, frozen pavement.',
    position: [-0.35, -0.075, 0.1425],
    normal: [-0.08, 0, 1],
    camera: { yaw: -38, pitch: 6, zoom: 0.85, focusAmount: 0.55 },
  },
  sole: {
    label: 'Vibram® outsole',
    chip: 'Vibram sole',
    text: 'Vibram rubber with deep lugs for grip on wet, icy and slippery surfaces.',
    position: [0.16, -0.02, 0.1855],
    normal: [0, 0, 1],
    camera: { yaw: 22, pitch: -4, zoom: 0.85, focusAmount: 0.55 },
  },
};

// Order of the bottom chips and of the numbered callouts on the exploded view
export const HOTSPOT_ORDER = ['upper', 'membrane', 'air', 'sole'];

// Inspect mode embeds handheld.html unchanged, so the camera limits, auto-spin and gestures are
// handheld's own (see DEFAULTS in splat-viewer.js).
