// `key` is the phase that stands for the exercise in a still. The athlete works the LEFT side; the app mirrors "(right)".
// Each exercise: camera, optional mat [x, z, half-length, half-width], frame(t) → pose, muscles(t, joints) → what glows.
const wave = (t) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
/** Out and back with a rest at each end: up during `a..b`, down during `c..d` (phases 0-1). */
const upDown = (t, a, b, c, d) => smooth(a, b, t) * (1 - smooth(c, d, t));
/** Put a hand flat on the floor under its shoulder with the arm locked straight. */
function plant(p, dz = 0.02) {
  const J = solve(p);
  for (const [s, k] of [[1, "L"], [-1, "R"]]) {
    const S = J["sh" + k], y = 0.045, z = S[2] + Math.sign(S[2]) * dz, r = 0.5285, x = Math.sqrt(Math.max(0, r * r - (S[1] - y) ** 2 - dz * dz));
    p["hand" + k] = { ...p["hand" + k], pos: [S[0] - x, y, z] };
  }
  return p;
}
const EXERCISES = {
  "fire-hydrants": {
    seconds: 3.6, fps: 20, key: 0.5, style: "app",
    cam: { at: [-0.04, 0.29, 0.06], el: 17, dist: 6, zoom: 4.0, sun: [-0.35, 1.6, 0.4] }, mat: [0.04, 0, 0.62, 0.32],
    frame(t) {
      const k = upDown(t, 0.1, 0.42, 0.58, 0.95), a = (78 * k * Math.PI) / 180, P = [0.24, 0.478, 0], u = V.norm([-1, 0.17, 0]), f = V.cross([0, 0, 1], u);
      const hip = V.at(P, [[0, 0, 1], 0.088]), knee = V.at(hip, [[0, -Math.cos(a), Math.sin(a)], L.thigh]);
      return plant({
        cam: { az: 46 },
        pelvis: { pos: P, u, f }, chest: { u, f }, head: { u: [-0.93, 0.32, 0], f: [-0.32, -0.93, 0] },
        handL: { pos: [-0.235, 0.05, 0.19], pole: [1, 0, 0.15], dir: [-1, -0.12, 0], n: [0, 1, 0] }, handR: { pos: [-0.235, 0.05, -0.19], pole: [1, 0, -0.15], dir: [-1, -0.12, 0], n: [0, 1, 0] },
        footL: { knee, pos: V.at(knee, [[1, 0.02, 0], L.shin]), toe: V.norm([0.75, -0.66 * Math.cos(a), 0.66 * Math.sin(a)]), up: V.norm([-0.66, -0.75 * Math.cos(a), 0.75 * Math.sin(a)]) },
        footR: { knee: [0.24, 0.058, -0.088], pos: [0.65, 0.05, -0.088], toe: [1, -0.05, 0], up: [0.05, -1, 0] },
      });
    },
    muscles: (t, J) => [[V.at(J.hipL, [J.pe.l, 0.075], [J.pe.f, -0.05], [J.pe.u, -0.045]), V.at(J.hipL, [J.pe.l, 0.04], [J.pe.f, -0.09], [J.pe.u, 0.02]), 0.1, 0.25 + 0.75 * upDown(t, 0.1, 0.4, 0.6, 0.95)]],
  },
  "cat-cow": {
    seconds: 5.2, fps: 20, key: 0.48, style: "app",
    cam: { at: [0.06, 0.34, 0], az: 20, el: 11, dist: 6, zoom: 4.5, sun: [-0.35, 1.6, 0.4] }, mat: [0.1, 0, 0.66, 0.32],
    frame(t) {
      const k = upDown(t, 0.04, 0.42, 0.54, 0.92), dir = (deg) => { const a = (deg * Math.PI) / 180; return { u: [-Math.cos(a), Math.sin(a), 0], f: [-Math.sin(a), -Math.cos(a), 0] }; };
      let pitch = 0, dx = 0, pose; // hands and knees stay put: tilt the back and slide the hips until the shoulders sit over the hands
      for (let i = 0; i < 12; i++) {
        const P = [0.24 + dx, 0.058 + Math.sqrt(L.thigh ** 2 - Math.min(0.09, dx * dx)), 0], hand = (z) => ({ pos: [-0.235, 0.045, z], pole: [1, 0, z], dir: [-1, -0.12, 0], n: [0, 1, 0] });
        const foot = (z) => ({ knee: [0.24, 0.058, z], pos: [0.65, 0.05, z], toe: [1, -0.05, 0], up: [0.05, -1, 0] });
        pose = { pelvis: { pos: P, ...dir(pitch + mix(-26, 46, k)) }, chest: dir(pitch + mix(-2, 4, k)), upper: dir(pitch + mix(30, -44, k)), head: dir(pitch + mix(48, -82, k)), prot: mix(-0.02, 0.05, k), handL: hand(0.185), handR: hand(-0.185), footL: foot(0.088), footR: foot(-0.088) };
        const s = solve(pose).shL; pitch += ((0.57 - s[1]) / 0.45) * 57.3 * 0.8; dx += (-0.225 - s[0]) * 0.8;
      }
      return pose;
    },
    muscles: (t, J) => [[V.at(J.waist, [J.pe.f, -0.1], [J.pe.u, -0.05]), V.at(J.rib, [J.ch.f, -0.11], [J.ch.u, 0.1]), 0.075, 0.2 + 0.8 * upDown(t, 0.04, 0.42, 0.54, 0.92)]],
  },
  "kettlebell-swing": {
    seconds: 1.9, fps: 25, key: 0.4, style: "app",
    cam: { at: [0.16, 0.82, 0], az: 27, el: 8, dist: 7, zoom: 3.45, sun: [-0.35, 1.7, 0.5] },
    frame(t) {
      const th = (18 - 70 * Math.cos(2 * Math.PI * t)) * (Math.PI / 180), h = 1 - smooth(0.02, 0.34, t) * (1 - smooth(0.7, 0.97, t));
      const lean = (mix(-4, 66, h) * Math.PI) / 180, u = [Math.sin(lean), Math.cos(lean), 0], f = [Math.cos(lean), -Math.sin(lean), 0];
      const P = [mix(0.02, -0.29, h), mix(0.895, 0.755, h), 0], hu = V.norm(V.mix([0.03, 1, 0], [0.72, 0.62, 0], h));
      const sh = V.at(P, [u, 0.445]), arm = [Math.sin(th), -Math.cos(th), 0], hand = V.at(sh, [arm, 0.505]);
      const wrist = (z) => ({ pos: V.add(hand, [0, 0, z]), pole: [Math.cos(th) * -1, -1, z * 22], dir: arm, n: V.norm([Math.cos(th), Math.sin(th), 0]) });
      return {
        pelvis: { pos: P, u, f }, chest: { u: V.norm(V.add(u, [0, 0.12 * h, 0])), f }, head: { u: hu, f: V.norm([hu[1], -hu[0], 0]) }, prot: 0.02,
        handL: wrist(-0.032), handR: wrist(0.032), bell: { pos: V.at(hand, [arm, 0.235]), up: V.mul(arm, -1) },
        footL: { pos: [0, 0.08, -0.21], pole: [1, 0, -0.35], toe: [0.96, 0, -0.28] }, footR: { pos: [0, 0.08, 0.21], pole: [1, 0, 0.35], toe: [0.96, 0, 0.28] },
      };
    },
    muscles: (t, J) => (["L", "R"].map((k) => [V.at(J["hip" + k], [J.pe.f, -0.09], [J.pe.u, 0.0]), V.at(J["hip" + k], [J.pe.f, -0.08], [J.pe.u, -0.09]), 0.1, 0.2 + 0.8 * Math.max(0, 1 - Math.abs(t - 0.24) / 0.2)])),
    under(t, { cx, project, solveAt, h }) { // where the bell has just been
      const pts = []; for (let i = 0; i <= 26; i++) pts.push(project(solveAt(t - i * 0.0085).f.bell.pos));
      const speed = Math.hypot(pts[0][0] - pts[4][0], pts[0][1] - pts[4][1]) / h; cx.lineCap = "round"; cx.strokeStyle = "#f0b13e";
      for (let i = pts.length - 2; i >= 0; i--) { const a = 1 - i / 26; cx.globalAlpha = a * a * clamp(speed * 9) * 0.85; cx.lineWidth = h * 0.085 * a; cx.beginPath(); cx.moveTo(...pts[i + 1]); cx.lineTo(...pts[i]); cx.stroke(); }
      cx.globalAlpha = 1;
    },
  },
  "russian-twists": {
    seconds: 3.2, fps: 20, key: 0.25, style: "app",
    cam: { at: [0, 0.33, 0.12], az: 24, el: 13, dist: 6, zoom: 5.0, sun: [-0.4, 1.6, 0.45] },
    frame(t) {
      const s = Math.sin(2 * Math.PI * t), k = Math.tanh(1.5 * s) / Math.tanh(1.5), yaw = 50 * k, lean = (41 * Math.PI) / 180;
      const u = [0, Math.cos(lean), -Math.sin(lean)], f = [0, Math.sin(lean), Math.cos(lean)], cf = V.rot(f, u, yaw), P = [0, 0.125, -0.08];
      const reach = V.rot(f, u, yaw * 1.42), rib = V.at(P, [u, 0.31]), hands = V.at(rib, [reach, 0.385], [u, -0.12 - 0.05 * Math.abs(k)]); hands[1] = Math.max(hands[1], 0.13);
      const side = V.cross(u, reach), hold = (d) => ({ pos: V.at(hands, [side, d * 0.075], [u, d * 0.012], [reach, d * 0.012]), pole: V.at([0, 0, 0], [side, d * 0.9], [u, -1]), dir: V.at(reach, [reach, -0.55], [side, -d], [u, -0.1]), n: V.at(reach, [u, 0.35]) });
      return {
        pelvis: { pos: P, u, f }, chest: { u: V.norm(V.add(u, [0, 0.12, 0.02])), f: cf }, head: { u: V.norm([0.03 * k, 1, -0.22]), f: V.rot([0, 0.1, 1], [0, 1, 0], yaw * 0.85) }, prot: 0.02,
        handL: hold(1), handR: hold(-1),
        footL: { pos: [0.085, 0.25, 0.6], pole: [0.12, 1, 0.3], toe: [0.04, 0.12, 1] }, footR: { pos: [-0.085, 0.25, 0.6], pole: [-0.12, 1, 0.3], toe: [-0.04, 0.12, 1] },
      };
    },
    under(t, { cx, project, solveAt, h, pal }) { // the path of the hands, with a head pointing where they go next
      const at = (q) => { const { f } = solveAt(q); return project(V.add(V.mix(f.handL.pos, f.handR.pos, 0.5), [0, -0.09, 0])); }, pts = []; for (let i = 0; i <= 40; i++) pts.push(at(0.25 + i / 80));
      cx.strokeStyle = cx.fillStyle = pal[12]; cx.lineWidth = h * 0.011; cx.lineCap = "round"; cx.setLineDash([h * 0.004, h * 0.026]); cx.beginPath(); pts.forEach((p, i) => cx[i ? "lineTo" : "moveTo"](...p)); cx.stroke(); cx.setLineDash([]);
    },
    muscles: (t, J) => { const s = Math.sin(2 * Math.PI * t); return [1, -1].map((d) => [V.at(J.waist, [J.ch.l, d * 0.12], [J.ch.f, 0.05], [J.ch.u, 0.05]), V.at(J.waist, [J.ch.l, d * 0.10], [J.ch.f, 0.07], [J.ch.u, -0.04]), 0.125, clamp(0.25 + 0.95 * Math.max(0, d * s))]); },
  },
  "scapular-push-ups": {
    seconds: 3.6, fps: 20, key: 0.5, style: "app",
    cam: { at: [0.05, 0.26, 0.04], az: -40, el: 46, dist: 6, zoom: 4.15, sun: [-0.3, 1.7, 0.4] }, mat: [0.13, 0, 0.80, 0.34],
    frame(t) {
      const k = upDown(t, 0.06, 0.4, 0.56, 0.92), prot = mix(-0.055, 0.05, k);
      const ank = [0.80, 0.13, 0], tall = 0.045 + 0.527;
      const nb = [-0.42, tall + prot + 0.0, 0], P0 = V.mix(nb, ank, 0.37), P = [P0[0], 0.475, 0], u = V.norm(V.sub(nb, P)), f = V.norm(V.cross([0, 0, 1], u));
      const cu = V.norm(V.add(u, [0, mix(0.05, -0.05, k), 0]));
      const hand = (z) => ({ pos: [-0.40, 0.05, z], pole: [0.6, 0, z * 3], dir: [-1, -0.12, 0], n: [0, 1, 0] });
      const foot = (z) => ({ pos: [0.80, 0.135, z], pole: [0, -1, 0], toe: [-0.35, -0.93, 0], up: [-0.93, 0.35, 0] });
      const pose = { pelvis: { pos: P, u, f }, chest: { u: cu, f }, head: { u: V.norm([-0.97, 0.12, 0]), f: [-0.12, -0.97, 0] }, prot, scap: mix(0.034, 0.094, k), handL: hand(0.2), handR: hand(-0.2), footL: foot(0.1), footR: foot(-0.1) };
      // The hands never move, so the shoulders may not either: shift the body until they sit over the hands.
      const J = solve(pose); pose.pelvis.pos = V.add(P, [-0.42 - J.shL[0], 0.572 - J.shL[1], 0]);
      for (const [s, h] of [[1, pose.handL], [-1, pose.handR]]) h.pos = [-0.43, 0.045, s * 0.19];
      return pose;
    },
    muscles: (t, J) => { const k = upDown(t, 0.06, 0.4, 0.56, 0.92), q = (d, x, y, z) => V.at(J.rib, [J.ch.l, d * x], [J.ch.u, y], [J.ch.f, z]);
      return [[q(1, 0, 0.12, -0.11), q(1, 0, -0.03, -0.11), 0.085, 1 - k], [q(1, 0.135, 0.03, -0.0), q(1, 0.13, -0.09, 0.0), 0.085, k], [q(-1, 0.135, 0.03, 0), q(-1, 0.13, -0.09, 0), 0.085, k]]; },
  },
};
