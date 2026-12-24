(() => {
  // ../../src/lib/exercise-figures/limbs.ts
  var FL = 86;
  var THIGH = 18;
  var SHIN = 16;
  var FOOT = 8;
  var UPPER = 12;
  var FORE = 12;
  var r1 = (v) => Math.round(v * 10) / 10;
  var polar = (o, deg, len) => [r1(o[0] + Math.cos(deg * Math.PI / 180) * len), r1(o[1] + Math.sin(deg * Math.PI / 180) * len)];
  function reach(root, end, l1, l2, bend) {
    const dx = end[0] - root[0], dy = end[1] - root[1];
    const full = Math.hypot(dx, dy) || 0.01;
    const d = Math.min(full, l1 + l2 - 0.05);
    const ux = dx / full, uy = dy / full;
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    return [[r1(root[0] + ux * along + bend * uy * off), r1(root[1] + uy * along - bend * ux * off)], [r1(root[0] + ux * d), r1(root[1] + uy * d)]];
  }
  function leg(hip, ankle, bend = 1, foot = 7) {
    const [k, a] = reach(hip, ankle, THIGH, SHIN, bend);
    return [k, a, polar(a, foot, FOOT)];
  }
  function legA(hip, thigh, shin, foot) {
    const k = polar(hip, thigh, THIGH);
    const a = polar(k, shin, SHIN);
    return [k, a, polar(a, foot, FOOT)];
  }
  function arm(shoulder, wrist, bend = -1) {
    return reach(shoulder, wrist, UPPER, FORE, bend);
  }
  function armA(shoulder, upper, fore) {
    const e = polar(shoulder, upper, UPPER);
    return [e, polar(e, fore, FORE)];
  }

  // ../../src/lib/exercise-figures/legs.ts
  var STAND = { h: [48, 16], n: [48, 26], p: [47, 51], aN: [[49, 39], [50, 51]], aF: [[47, 39], [48, 51]], lN: [[47, 69], [46, FL - 1], [54, FL]], lF: [[48, 69], [48, FL - 1], [56, FL]] };
  function at(pose, dx, dy = 0) {
    const m = (q) => [r1(q[0] + dx), r1(q[1] + dy)];
    const out = { ...pose, h: m(pose.h), n: m(pose.n), p: m(pose.p) };
    for (const k of ["sN", "sF", "pN", "pF"]) if (pose[k]) out[k] = m(pose[k]);
    for (const k of ["aN", "aF", "lN", "lF"]) if (pose[k]) out[k] = pose[k].map(m);
    return out;
  }
  var STAND_HIPS = { ...STAND, aN: arm([48, 26], [49, 48]), aF: arm([48, 26], [51, 47]) };
  var LUNGE = { h: [45.5, 32], n: [45, 42], p: [44, 67], aN: arm([45, 42], [45, 63]), aF: arm([45, 42], [47, 62]), lN: leg([44, 67], [58, FL - 1]), lF: legA([44, 67], 112, 198, 70) };
  function swapSides(pose) {
    const out = { ...pose };
    const sw = (a, b) => {
      const x = pose[a], y = pose[b];
      if (y) out[a] = y.map((q) => [q[0] - 1, q[1]]);
      if (x) out[b] = x.map((q) => [q[0] + 1, q[1]]);
    };
    sw("aN", "aF");
    sw("lN", "lF");
    return out;
  }
  function reflect(pose, axis = 50) {
    const m = (q) => [r1(2 * axis - q[0]), q[1]];
    const out = { h: m(pose.h), n: m(pose.n), p: m(pose.p) };
    const pairs = [["sN", "sF"], ["pN", "pF"], ["aN", "aF"], ["lN", "lF"]];
    for (const [a, b] of pairs) {
      if (pose[a]) out[b] = Array.isArray(pose[a][0]) ? pose[a].map(m) : m(pose[a]);
      if (pose[b]) out[a] = Array.isArray(pose[b][0]) ? pose[b].map(m) : m(pose[b]);
    }
    const other = { aN: "aF", aF: "aN", lN: "lF", lF: "lN" };
    if (pose.z) out.z = pose.z.map((k) => other[k] ?? k);
    return out;
  }
  var SUPINE_Z = ["lF", "torso", "lN", "aN", "head"];
  var WALL = { t: "line", a: [68.6, 90], b: [68.6, 6] };
  var SKATER = {
    h: [69, 30],
    n: [67, 39],
    p: [65, 58],
    sN: [75, 40],
    sF: [59, 39],
    pN: [70, 58],
    pF: [60, 59],
    aN: [[83, 48], [88, 58]],
    aF: [[60, 51], [70, 56]],
    lN: [[73, 71], [71, 84], [73, 87]],
    lF: [[70, 73], [83, 79], [88, 82]],
    z: ["lF", "torso", "lN", "aF", "aN", "head"]
  };
  var SKATER_AIR = {
    h: [50, 13],
    n: [50, 23],
    p: [50, 45],
    sN: [58, 23],
    sF: [42, 23],
    pN: [55, 45],
    pF: [45, 45],
    aN: [[66, 31], [72, 41]],
    aF: [[34, 31], [28, 41]],
    lN: [[62, 59], [66, 72], [69, 76]],
    lF: [[38, 59], [34, 72], [31, 76]],
    z: ["lF", "torso", "lN", "aF", "aN", "head"]
  };
  var FRONT = {
    h: [50, 16],
    n: [50, 26],
    p: [50, 51],
    sN: [58, 27],
    sF: [42, 27],
    pN: [55, 51],
    pF: [45, 51],
    aN: [[61, 39], [62, 50]],
    aF: [[39, 39], [38, 50]],
    lN: [[56, 68], [56, 84], [58, 87]],
    lF: [[44, 68], [44, 84], [42, 87]]
  };
  var clasp = (x, y) => ({ aN: [[x + 11, y + 11], [x + 2, y + 8]], aF: [[x - 11, y + 11], [x - 2, y + 8]] });
  var RUN_N = [49, 25];
  var RUN_P = [47, 50];
  var RUN = { h: [50, 15], n: RUN_N, p: RUN_P, aN: armA(RUN_N, 125, 50), aF: armA(RUN_N, 55, -35), lN: legA(RUN_P, 90, 90, 7), lF: leg(RUN_P, [45, 82], 1, 30) };
  var RUN_SWITCH = { ...RUN, aN: armA(RUN_N, 100, 20), aF: armA(RUN_N, 85, 5), lN: leg(RUN_P, [44, 82], 1, 30), lF: leg(RUN_P, [47, 82], 1, 30) };
  var HIGH_KNEE = { ...RUN, lN: legA(RUN_P, -3, 92, 5) };
  var BUTT_KICK = { ...RUN, aN: armA(RUN_N, 110, 40), aF: armA(RUN_N, 70, -20), lN: legA(RUN_P, 97, -115, 195) };
  var A_SKIP = at({ ...RUN, aN: armA(RUN_N, 140, 60), aF: armA(RUN_N, 40, -55), lN: legA(RUN_P, -20, 85, -10), lF: legA(RUN_P, 92, 95, 55) }, 0, -4);
  var SKIP_LAND = { ...at(STAND, 0, 6), aN: armA([48, 32], 100, 30), aF: armA([48, 32], 85, 15) };
  var KNEE_HUG = { ...STAND, aN: arm([48, 26], [59, 41]), aF: arm([48, 26], [60, 43]), lN: legA([47, 51], -55, 97, 20), lF: leg([47, 51], [48, FL - 1]) };
  var BOUND = { h: [55, 16], n: [53, 26], p: [48, 50], aN: armA([53, 26], 140, 80), aF: armA([53, 26], 30, -50), lN: legA([48, 50], -5, 80, 10), lF: legA([48, 50], 135, 190, 150) };
  var LEGS = {
    squats: {
      frames: [
        { ...STAND, aN: [[58, 30], [69, 31]], aF: [[59, 28], [70, 29]] },
        { h: [43, 33], n: [45, 42], p: [33, 62], aN: [[56, 45], [67, 45]], aF: [[57, 43], [68, 43]], lN: [[51, 64], [46, FL - 1], [54, FL]], lF: [[52, 63], [48, FL - 1], [56, FL]] }
      ]
    },
    "glute-bridge": {
      frames: [
        { h: [84, 81], n: [75, 82], p: [48, 83], aN: [[64, 85], [53, 86]], lN: [[33, 66], [24, FL - 1], [16, FL]], lF: [[35, 65], [27, FL - 1], [19, FL]], z: ["lF", "torso", "lN", "aN", "head"] },
        { h: [84, 81], n: [75, 81], p: [49, 66], aN: [[64, 85], [53, 86]], lN: [[31, 63], [24, FL - 1], [16, FL]], lF: [[33, 62], [27, FL - 1], [19, FL]], z: ["lF", "torso", "lN", "aN", "head"] }
      ]
    },
    "single-leg-glute-bridge": {
      frames: [
        { h: [84, 81], n: [75, 82], p: [48, 83], aN: [[64, 85], [53, 86]], lN: leg([48, 83], [26, FL - 1], -1, 173), lF: legA([48, 83], 193, 193, -95), z: SUPINE_Z },
        { h: [84, 81], n: [75, 81], p: [49, 66], aN: [[64, 85], [53, 86]], lN: leg([49, 66], [26, FL - 1], -1, 173), lF: legA([49, 66], 190, 190, -100), z: SUPINE_Z }
      ]
    },
    // Seen from the front and a little above: the knees come towards the viewer (down the picture), so the open legs make a diamond.
    clamshells: {
      frames: [
        { h: [85, 67], n: [75, 67], p: [50, 70], sN: [74, 61], sF: [75, 74], pN: [50, 65], pF: [50, 74], aN: [[63, 55], [54, 62]], aF: [[86, 75], [96, 73]], lN: [[36, 78], [24, 73], [19, 75]], lF: [[36, 86], [24, 78], [19, 80]] },
        { h: [85, 67], n: [75, 67], p: [50, 70], sN: [74, 61], sF: [75, 74], pN: [50, 65], pF: [50, 74], aN: [[63, 55], [54, 62]], aF: [[86, 75], [96, 73]], lN: [[36, 59], [24, 73], [19, 75]], lF: [[36, 86], [24, 78], [19, 80]] }
      ]
    },
    // Seen from behind and a little above, kneeling on a mat: the back recedes to the shoulders, the arms are the far
    // pair of "table legs", the lower legs point at the viewer. No floor line — the mat is the ground.
    // Seen from directly above (head at the top, crawling position): a side
    // view can't tell a fire hydrant from a donkey kick, and from above the
    // bent knee swinging OUT to the side is the whole picture.
    "fire-hydrants": {
      floor: null,
      frames: [
        { h: [50, 20], n: [50, 29], p: [50, 56], sN: [41, 30], sF: [59, 30], pN: [44, 56], pF: [56, 56], aN: [[40, 20], [40, 10]], aF: [[60, 20], [60, 10]], lN: [[44, 60], [44, 78], [44, 86]], lF: [[56, 60], [56, 78], [56, 86]], z: ["lF", "lN", "aF", "aN", "torso", "head"] },
        { h: [50, 20], n: [50, 29], p: [50, 56], sN: [41, 30], sF: [59, 30], pN: [44, 56], pF: [56, 56], aN: [[40, 20], [40, 10]], aF: [[60, 20], [60, 10]], lN: [[27, 58], [27, 76], [27, 84]], lF: [[56, 60], [56, 78], [56, 86]], z: ["lF", "lN", "aF", "aN", "torso", "head"] }
      ]
    },
    "donkey-kicks": {
      frames: [
        { h: [76, 59], n: [67, 62], p: [42, 67], aN: [[68, 74], [69, FL]], aF: [[70, 74], [71, FL]], lN: [[41, 85], [25, 86], [17, 87]], lF: [[43, 85], [27, 86], [19, 87]] },
        { h: [76, 59], n: [67, 62], p: [42, 67], aN: [[68, 74], [69, FL]], aF: [[70, 74], [71, FL]], lN: legA([42, 67], 180, -90, 180), lF: [[43, 85], [27, 86], [19, 87]] }
      ]
    },
    "hip-thrust": {
      props: [{ t: "box", x: 66, y: 72, w: 24, h: 18 }],
      frames: [
        { h: [77, 58], n: [69, 65], p: [51, 82], aN: arm([69, 65], [52, 79], -1), lN: leg([51, 82], [28, FL - 1], -1, 173), lF: leg([51, 82], [31, FL - 1], -1, 173), z: SUPINE_Z },
        { h: [79, 62], n: [70, 66], p: [45, 67], aN: arm([70, 66], [47, 65], -1), lN: leg([45, 67], [28, FL - 1], -1, 173), lF: leg([45, 67], [31, FL - 1], -1, 173), z: SUPINE_Z }
      ]
    },
    "hamstring-slider-curl": {
      frames: [
        { h: [84, 81], n: [75, 81], p: [50, 68], aN: [[64, 85], [53, 86]], lN: leg([50, 68], [27, FL], -1, -110), lF: leg([50, 68], [30, FL], -1, -110), z: SUPINE_Z },
        { h: [84, 81], n: [75, 81], p: [52, 76], aN: [[64, 85], [53, 86]], lN: leg([52, 76], [20, FL], -1, -110), lF: leg([52, 76], [23, FL], -1, -110), z: SUPINE_Z }
      ],
      key: 0
    },
    "nordic-hamstring-curl": {
      props: [{ t: "box", x: 20, y: 76, w: 7, h: 5.5, front: true }],
      frames: [
        { h: [41, 32], n: [40, 42], p: [40, 67], aN: armA([40, 42], 80, -30), aF: armA([40, 42], 70, -35), lN: [[40, 85], [24, 86], [16, 87]], lF: [[42, 85], [26, 86], [18, 87]] },
        { h: [77.5, 47.5], n: [70.4, 54.6], p: [52.7, 72.3], aN: armA([70.4, 54.6], 100, 0), aF: armA([70.4, 54.6], 90, -5), lN: [[40, 85], [24, 86], [16, 87]], lF: [[42, 85], [26, 86], [18, 87]] }
      ]
    },
    // Reverse: the front foot stays, the other steps BACK. Forward: the back foot stays, the lead leg steps FORWARD.
    "reverse-lunges": { frames: [at(STAND_HIPS, 12), LUNGE] },
    "forward-lunges": { frames: [at(STAND_HIPS, -17), at(LUNGE, 14)] },
    "split-squat": {
      frames: [
        { h: [43.5, 21], n: [43, 31], p: [43, 56], aN: arm([43, 31], [44, 52]), aF: arm([43, 31], [46, 51]), lN: leg([43, 56], [58, FL - 1]), lF: leg([43, 56], [27, FL - 1], 1, 7) },
        { h: [43.5, 32], n: [43, 42], p: [43, 67], aN: arm([43, 42], [44, 63]), aF: arm([43, 42], [46, 62]), lN: leg([43, 67], [58, FL - 1]), lF: leg([43, 67], [25, 80], 1, 65) }
      ]
    },
    "bulgarian-split-squat": {
      props: [{ t: "box", x: 10, y: 73, w: 20, h: 17 }],
      frames: [
        { h: [47.5, 19], n: [47, 29], p: [46, 54], aN: arm([47, 29], [47, 50]), aF: arm([47, 29], [49, 49]), lN: leg([46, 54], [56, FL - 1]), lF: leg([46, 54], [25, 68], 1, 170) },
        { h: [46.5, 33], n: [45, 43], p: [42, 68], aN: arm([45, 43], [43, 64]), aF: arm([45, 43], [45, 63]), lN: leg([42, 68], [56, FL - 1]), lF: leg([42, 68], [25, 68], 1, 170) }
      ]
    },
    "step-ups": {
      props: [{ t: "box", x: 55, y: 80, w: 26, h: 10 }],
      frames: [
        { h: [51, 18], n: [50, 28], p: [47, 53], aN: armA([50, 28], 100, 60), aF: armA([50, 28], 75, 20), lN: leg([47, 53], [62, 75]), lF: leg([47, 53], [41, FL - 1]) },
        { h: [62.5, 8.5], n: [62, 18], p: [62, 43], aN: armA([62, 18], 110, 80), aF: armA([62, 18], 60, -20), lN: leg([62, 43], [62, 75]), lF: legA([62, 43], 5, 92, 15) }
      ]
    },
    "single-leg-deadlift": {
      frames: [
        { ...STAND, lN: leg([47, 51], [48, FL - 1]), lF: legA([47, 51], 100, 118, 50) },
        { h: [80.5, 48], n: [71, 50], p: [46, 51.3], aN: [[71.5, 62], [72, 74]], aF: [[69.5, 62], [70, 74]], lN: leg([46, 51.3], [48, FL - 1]), lF: legA([46, 51.3], 182, 182, 100) }
      ]
    },
    "pistol-squat": {
      frames: [
        { h: [46.5, 16], n: [46, 26], p: [45, 51], aN: armA([46, 26], 12, 2), aF: armA([46, 26], 6, -4), lF: leg([45, 51], [46, FL - 1]), lN: legA([45, 51], 58, 58, -25) },
        { h: [52, 49], n: [46, 57], p: [30, 76], aN: armA([46, 57], -12, -18), aF: armA([46, 57], -18, -24), lF: leg([30, 76], [46, FL - 1]), lN: legA([30, 76], 3, 3, -75) }
      ]
    },
    "wall-sit": {
      props: [{ t: "line", a: [30, 90], b: [30, 18] }],
      frames: [
        { h: [38, 33], n: [37, 43], p: [37, 68], aN: [[38, 55], [42, 66]], lN: [[55, 68], [55, FL - 1], [63, FL]], lF: [[56, 67], [57, FL - 1], [65, FL]] }
      ]
    },
    "good-mornings": {
      frames: [
        { ...STAND, aN: [[55, 17], [46, 15]], aF: [[56, 19], [47, 17]] },
        { h: [75, 44.8], n: [65.1, 46.5], p: [41, 53], aN: [[75.6, 50.9], [75.2, 41.7]], aF: [[76.5, 52], [76, 43]], lN: leg([41, 53], [46, FL - 1]), lF: leg([41, 53], [48, FL - 1]) }
      ]
    },
    // The floor is drawn lower (97) so that the jump has room for both the air under the feet and the arms above the head.
    "jump-squats": {
      floor: 97,
      frames: [
        { h: [43, 40], n: [45, 49], p: [33, 69], aN: armA([45, 49], 135, 140), aF: armA([45, 49], 125, 130), lN: leg([33, 69], [46, 92]), lF: leg([33, 69], [48, 92]) },
        { h: [48.5, 8.5], n: [48, 18], p: [47, 43], aN: armA([48, 18], -30, -35), aF: armA([48, 18], -20, -25), lN: legA([47, 43], 90, 92, 60), lF: legA([47, 43], 86, 90, 60) }
      ]
    },
    "box-jumps": {
      props: [{ t: "box", x: 58, y: 70, w: 32, h: 20 }],
      frames: [
        { h: [43, 29], n: [38, 38], p: [26, 60], aN: armA([38, 38], 140, 155), aF: armA([38, 38], 130, 145), lN: leg([26, 60], [34, FL - 1]), lF: leg([26, 60], [36, FL - 1]) },
        { h: [61, 9], n: [56, 18], p: [46, 41], aN: armA([56, 18], 0, -30), aF: armA([56, 18], 10, -20), lN: legA([46, 41], 20, 110, 50), lF: legA([46, 41], 14, 105, 50) },
        { h: [76, 18], n: [71, 27], p: [59, 49], aN: armA([71, 27], 50, 10), aF: armA([71, 27], 40, 0), lN: leg([59, 49], [69, 65]), lF: leg([59, 49], [71, 65]) }
      ]
    },
    "broad-jump": {
      frames: [
        { h: [38, 40], n: [32, 48], p: [15, 66], aN: armA([32, 48], 150, 160), aF: armA([32, 48], 140, 150), lN: leg([15, 66], [24, FL - 1]), lF: leg([15, 66], [26, FL - 1]) },
        { h: [79, 15], n: [73, 23], p: [61, 45], aN: armA([73, 23], 10, -15), aF: armA([73, 23], 20, -5), lN: legA([61, 45], 25, 105, 30), lF: legA([61, 45], 18, 100, 30) }
      ]
    },
    "pogo-hops": {
      floor: 96,
      frames: [
        { h: [48, 23], n: [48, 33], p: [47, 58], aN: armA([48, 33], 100, 25), aF: armA([48, 33], 92, 18), lN: leg([47, 58], [46, 91]), lF: leg([47, 58], [48, 91]) },
        { h: [48, 9], n: [48, 19], p: [47, 44], aN: armA([48, 19], 100, 25), aF: armA([48, 19], 92, 18), lN: legA([47, 44], 88, 92, 62), lF: legA([47, 44], 84, 90, 62) }
      ]
    },
    // Front view, three frames so the leap between the two landings is drawn: land left, in the air, land right.
    "skater-jumps": {
      frames: [SKATER, SKATER_AIR, reflect(SKATER)]
    },
    // Calf raises: the toes never move, the ankle (heel) rises 5.5 and the whole body with it.
    "calf-raises-straight-knee": {
      props: [WALL],
      frames: [
        { ...STAND, aN: arm([48, 26], [64.5, 36]) },
        { ...at(STAND, 3.3, -5.5), aN: arm([51.3, 20.5], [64.5, 33]), lN: leg([50.3, 45.5], [49.3, 79.5], 1, 54), lF: leg([50.3, 45.5], [51.3, 79.5], 1, 54) }
      ]
    },
    "calf-raises-bent-knee": {
      props: [WALL],
      frames: [
        { h: [43.5, 22], n: [43, 32], p: [40, 57], aN: arm([43, 32], [64.5, 41]), aF: [[42, 44], [44, 56]], lN: leg([40, 57], [46, FL - 1]), lF: leg([40, 57], [48, FL - 1]) },
        { h: [46.8, 16.5], n: [46.3, 26.5], p: [43.3, 51.5], aN: arm([46.3, 26.5], [64.5, 38]), aF: [[45.3, 38.5], [47.3, 50.5]], lN: leg([43.3, 51.5], [49.3, 79.5], 1, 54), lF: leg([43.3, 51.5], [51.3, 79.5], 1, 54) }
      ]
    },
    "single-leg-calf-raise": {
      props: [WALL],
      frames: [
        { ...STAND, aN: arm([48, 26], [64.5, 36]), lN: leg([47, 51], [46, FL - 1]), lF: legA([47, 51], 80, 160, 110) },
        { ...at(STAND, 3.3, -5.5), aN: arm([51.3, 20.5], [64.5, 33]), lN: leg([50.3, 45.5], [49.3, 79.5], 1, 54), lF: legA([50.3, 45.5], 80, 160, 110) }
      ]
    },
    "lateral-lunges": {
      frames: [
        { h: [50, 19], n: [50, 29], p: [50, 54], sN: [58, 30], sF: [42, 30], pN: [55, 54], pF: [45, 54], ...clasp(50, 30), lN: [[62.5, 69], [70, 84], [73, 87]], lF: [[37.5, 69], [30, 84], [27, 87]] },
        { h: [60, 32], n: [59, 42], p: [57, 63], sN: [67, 43], sF: [51, 42], pN: [62, 63], pF: [52, 63], ...clasp(59, 42), lN: [[74, 69], [70, 84], [73, 87]], lF: [[41, 73.5], [30, 84], [27, 87]] }
      ]
    },
    "curtsy-lunge": {
      frames: [
        { ...FRONT, ...clasp(50, 27) },
        { h: [51, 28], n: [51, 38], p: [50, 62], sN: [59, 39], sF: [43, 39], pN: [55, 62], pF: [45, 62], ...clasp(51, 39), lN: [[58, 73], [56, 84], [58, 87]], lF: [[59, 77], [73, 82], [78, 85]] }
      ]
    },
    "lateral-band-walks": {
      band: ["kN", "kF"],
      frames: [
        { h: [46, 27], n: [46, 37], p: [46, 60], sN: [54, 37], sF: [38, 37], pN: [51, 60], pF: [41, 60], aN: [[61, 47], [54, 57]], aF: [[31, 47], [38, 57]], lN: [[54, 73], [53, 84], [55, 87]], lF: [[38, 73], [39, 84], [37, 87]] },
        { h: [54, 27], n: [54, 37], p: [54, 60], sN: [62, 37], sF: [46, 37], pN: [59, 60], pF: [49, 60], aN: [[69, 47], [62, 57]], aF: [[39, 47], [46, 57]], lN: [[69, 72], [72, 84], [74, 87]], lF: [[42, 73], [39, 84], [37, 87]] }
      ]
    },
    // The free foot goes round three points in front of the body — "drawing" with the toes.
    "single-leg-balance-write-the-alphabet": {
      loop: "cycle",
      frames: [[[60, 64], [66, 71], [68, 76]], [[57, 64], [52, 73], [51, 78]], [[59, 66], [60, 78], [61, 83]]].map((lN) => ({
        h: [48, 16],
        n: [48, 26],
        p: [48, 51],
        sN: [56, 27],
        sF: [40, 27],
        pN: [53, 51],
        pF: [43, 51],
        aN: [[67, 31], [78, 29]],
        aF: [[29, 31], [18, 29]],
        lN,
        lF: [[45, 68], [47, 84], [45, 87]],
        z: ["aF", "lF", "torso", "lN", "aN", "head"]
      }))
    },
    "high-knees": { frames: [HIGH_KNEE, RUN_SWITCH, swapSides(HIGH_KNEE)], key: 0 },
    "butt-kicks": { frames: [BUTT_KICK, RUN_SWITCH, swapSides(BUTT_KICK)], key: 0 },
    // Knee drive with a hop, a landing on both feet between the two sides.
    "a-skips": { floor: 96, frames: [A_SKIP, SKIP_LAND, swapSides(A_SKIP)], key: 0 },
    // Knee up → the lower leg snaps out forward → the foot paws down to the floor.
    "b-skips": {
      loop: "cycle",
      key: 1,
      frames: [
        { ...RUN, lN: legA(RUN_P, -15, 95, 10) },
        { ...RUN, lN: legA(RUN_P, -8, 8, -70) },
        { ...RUN, aN: armA(RUN_N, 100, 30), aF: armA(RUN_N, 85, 15), lN: leg(RUN_P, [54, FL - 1]) }
      ]
    },
    // Sideways grapevine, front view: the trailing leg crosses in FRONT, the feet step apart, then it crosses BEHIND.
    carioca: {
      frames: [
        { ...FRONT, pN: [54, 51], pF: [46, 51], aN: [[69, 33], [80, 36]], aF: [[31, 33], [20, 36]], lN: [[53, 68], [50, 84], [48, 87]], lF: [[56, 67], [63, 83], [66, 86]], z: ["aF", "lN", "torso", "lF", "aN", "head"] },
        { ...FRONT, aN: [[69, 33], [80, 36]], aF: [[31, 33], [20, 36]], lN: [[60, 68], [65, 84], [68, 87]], lF: [[40, 68], [35, 84], [32, 87]] },
        { ...FRONT, pN: [54, 51], pF: [46, 51], aN: [[69, 33], [80, 36]], aF: [[31, 33], [20, 36]], lN: [[53, 68], [50, 84], [48, 87]], lF: [[56, 67], [63, 83], [66, 86]] }
      ],
      key: 0
    },
    bounding: {
      frames: [BOUND, { h: [51, 22], n: [50, 32], p: [47, 57], aN: armA([50, 32], 100, 30), aF: armA([50, 32], 85, 15), lN: leg([47, 57], [47, 83], 1, 25), lF: legA([47, 57], 60, 170, 120) }, swapSides(BOUND)],
      key: 0
    },
    // A rail behind the athlete to hold; the near leg swings forward and back.
    "leg-swings": {
      props: [{ t: "line", a: [20, 49], b: [80, 49], w: 2 }, { t: "line", a: [22, 49], b: [22, 90] }, { t: "line", a: [78, 49], b: [78, 90] }],
      frames: [
        { ...STAND, aF: [[50, 38], [53, 48]], aN: arm([48, 26], [45, 48]), lN: legA([47, 51], -18, -18, -90), lF: leg([47, 51], [48, FL - 1]) },
        { ...STAND, aF: [[50, 38], [53, 48]], aN: arm([48, 26], [45, 48]), lN: legA([47, 51], 128, 133, 200), lF: leg([47, 51], [48, FL - 1]) }
      ],
      key: 0
    },
    "walking-knee-hugs": { frames: [KNEE_HUG, STAND, swapSides(KNEE_HUG)], key: 0 }
  };

  // ../../src/lib/exercise-figures/core.ts
  var FL2 = 86;
  var HIGH_PLANK = {
    h: [80.5, 59.5],
    n: [71.5, 62],
    p: [47.7, 69],
    aN: [[71.5, 74], [72, FL2]],
    aF: [[73.5, 74], [74, FL2]],
    lN: [[30.6, 74], [13.5, 79], [16, FL2]],
    lF: [[32.6, 74], [15.5, 79], [18, FL2]]
  };
  var FOREARM_PLANK = {
    h: [83, 71.5],
    n: [73.5, 73],
    p: [48.9, 75.5],
    aN: [[73.5, 85], [85.5, 85.5]],
    aF: [[75.5, 85], [87.5, 85.5]],
    lN: [[31.2, 77.2], [13.5, 79], [16, FL2]],
    lF: [[33.2, 77.2], [15.5, 79], [18, FL2]]
  };
  var CLIMBER = {
    ...HIGH_PLANK,
    p: [48, 64.5],
    lN: [[30.5, 71.5], [13.5, 79], [16, FL2]],
    lF: [[32.5, 71.5], [15.5, 79], [18, FL2]]
  };
  var PUSH_UP_BOTTOM = {
    h: [86.5, 75.5],
    n: [77, 77.5],
    p: [52, 78.5],
    aN: [[66.5, 72], [72, FL2]],
    aF: [[68.5, 72], [74, FL2]],
    lN: [[34, 79], [16, 79.5], [17, FL2]],
    lF: [[36, 79], [18, 79.5], [19, FL2]]
  };
  var SUP_H = [84.5, 82];
  var SUP_N = [75, 83.5];
  var SUP_P = [50, 83.5];
  var ARM_BY_SIDE = [[63, 85], [51.5, 85.5]];
  var Z_SUPINE = ["aF", "lF", "torso", "lN", "head", "aN"];
  var ALL_FOURS = {
    h: [80.5, 60],
    n: [71.5, 63.5],
    p: [47, 66],
    aN: [[71.5, 75], [72, FL2]],
    aF: [[73.5, 75], [74, FL2]],
    lN: [[47, 85], [29, 85.5], [21.5, 86.5]],
    lF: [[49, 85], [31, 85.5], [23.5, 86.5]]
  };
  var DEAD_BUG_TABLE = {
    h: SUP_H,
    n: SUP_N,
    p: SUP_P,
    aN: [[75, 71.5], [75, 59.5]],
    aF: [[77, 71.5], [77.5, 59.5]],
    lN: [[50, 65.5], [32, 66], [30, 58.5]],
    lF: [[52, 65.5], [34, 65], [32, 57.5]]
  };
  var SIDE_PLANK = {
    h: [79.7, 62.8],
    n: [70.4, 64.7],
    p: [45.9, 69.8],
    sN: [68.8, 56.9],
    sF: [72, 72.5],
    pN: [44.9, 64.9],
    pF: [46.9, 74.7],
    aN: [[57.8, 52], [52, 62.5]],
    aF: [[72.6, 85], [81, 85.5]],
    lN: [[28, 71.5], [11.5, 77.5], [9, 81]],
    lF: [[29.3, 78.6], [11.7, 82.5], [9.5, 86]]
  };
  var FRONT_STAND = {
    h: [50, 18],
    n: [50, 28],
    p: [50, 53],
    sN: [58, 29],
    sF: [42, 29],
    pN: [55, 53],
    pF: [45, 53],
    aN: [[60, 41], [61, 53]],
    aF: [[40, 41], [39, 53]],
    lN: [[57, 70], [59, 84.5], [62, 86.5]],
    lF: [[43, 70], [41, 84.5], [38, 86.5]],
    z: ["lF", "lN", "torso", "aF", "aN", "head"]
  };
  var CORE = {
    // --- Planks and push-ups -------------------------------------------------------
    plank: { frames: [FOREARM_PLANK] },
    // Forearm plank ↔ high plank: the elbows are planted, then the hands.
    "plank-up-downs": {
      frames: [
        FOREARM_PLANK,
        // Halfway up: the near hand is planted and pushing, the far arm is still on its forearm.
        { h: [82, 66.5], n: [72.8, 68.5], p: [48.3, 72.5], aN: [[63.5, 76.5], [72, FL2]], aF: [[75.5, 85], [87.5, 85.5]], lN: [[30.9, 75.6], [13.5, 79], [16, FL2]], lF: [[32.9, 75.6], [15.5, 79], [18, FL2]] },
        HIGH_PLANK
      ]
    },
    "push-ups": { frames: [HIGH_PLANK, PUSH_UP_BOTTOM] },
    // Arms stay locked; only the chest sinks between the shoulders and rises again.
    "scapular-push-ups": {
      frames: [
        { ...HIGH_PLANK, h: [80.5, 65], n: [71.5, 67.5], aN: [[71.7, 76.5], [72, FL2]], aF: [[73.7, 76.5], [74, FL2]] },
        { ...HIGH_PLANK, h: [80.5, 58.5], n: [71.5, 61], aN: [[71.7, 73.5], [72, FL2]], aF: [[73.7, 73.5], [74, FL2]] }
      ]
    },
    // A push-up, then the extra push at the top that rounds the upper back.
    "push-up-plus": {
      frames: [
        PUSH_UP_BOTTOM,
        HIGH_PLANK,
        { ...HIGH_PLANK, h: [79.5, 60], n: [71, 56], aN: [[71.5, 71], [72, FL2]], aF: [[73.5, 71], [74, FL2]] }
      ]
    },
    // One hand taps the opposite shoulder, back down, then the other.
    "plank-shoulder-taps": {
      frames: [
        { ...HIGH_PLANK, aN: [[66, 72.5], [73.5, 65]] },
        HIGH_PLANK,
        { ...HIGH_PLANK, aF: [[68, 73.5], [73, 65.5]], z: ["lF", "torso", "lN", "aN", "aF", "head"] }
      ],
      key: 0
    },
    "mountain-climbers": {
      frames: [
        { ...CLIMBER, lN: [[64.5, 72], [47.5, 77], [50.5, 83.5]] },
        // The switch: both feet off the floor, knees passing under the hips.
        { ...CLIMBER, lN: [[55, 80.5], [37.5, 77.5], [39.5, 84.5]], lF: [[57, 80.5], [39.5, 77.5], [41.5, 84.5]] },
        { ...CLIMBER, lF: [[66.5, 72], [49.5, 77], [52.5, 83.5]] }
      ],
      key: 0
    },
    "pike-push-ups": {
      frames: [
        { h: [54.5, 75.5], n: [49.5, 66.8], p: [34.4, 46.9], aN: [[56.7, 76.4], [64, FL2]], aF: [[58.7, 76.4], [66, FL2]], lN: [[27.2, 63.5], [20, 80], [23, FL2]], lF: [[29.2, 63.5], [22, 80], [25, FL2]], z: ["aF", "lF", "torso", "lN", "head", "aN"] },
        { h: [75, 78.5], n: [68, 72], p: [47, 57], aN: [[58, 76], [64, FL2]], aF: [[60, 76], [66, FL2]], lN: [[33.5, 68.5], [20, 80], [23, FL2]], lF: [[35.5, 68.5], [22, 80], [25, FL2]], z: ["aF", "lF", "torso", "lN", "head", "aN"] }
      ]
    },
    // Standing forward fold → hands walk out to a high plank; the feet stay.
    inchworm: {
      frames: [
        { h: [37.5, 76], n: [33, 67.5], p: [15, 50], aN: [[39, 77], [45, FL2]], aF: [[41, 77], [47, FL2]], lN: [[15.5, 68], [16, 85], [24, FL2]], lF: [[17.5, 68], [18, 85], [26, FL2]] },
        { h: [58.5, 78], n: [53.7, 69.6], p: [37, 51], aN: [[61, 77.8], [68.5, FL2]], aF: [[63, 77.8], [70.5, FL2]], lN: [[29, 67.3], [19, 82], [24, FL2]], lF: [[31, 67.3], [21, 82], [26, FL2]] },
        { h: [87, 60.5], n: [78, 63], p: [54.2, 70], aN: [[78, 75], [78.5, FL2]], aF: [[80, 75], [80.5, FL2]], lN: [[37.1, 75], [20, 80], [23, FL2]], lF: [[39.1, 75], [22, 80], [25, FL2]] }
      ]
    },
    // --- Side planks (front view) --------------------------------------------------
    "side-plank": { frames: [{ ...SIDE_PLANK, aN: [[67.5, 45], [66.5, 33]] }] },
    "side-plank-hip-dips": {
      frames: [
        SIDE_PLANK,
        { ...SIDE_PLANK, p: [47.5, 77], pN: [47, 72], pF: [48, 82], aN: [[58.5, 56.5], [52, 66.5]], lN: [[29, 76], [11.5, 77.5], [9, 81]], lF: [[30, 83.5], [11.7, 82.5], [9.5, 86]] }
      ]
    },
    // Top ankle on the bench, bottom leg hanging free underneath it.
    "copenhagen-plank": {
      frames: [
        {
          h: [80.5, 63.5],
          n: [71, 64.5],
          p: [45.5, 65.5],
          sN: [70, 56.5],
          sF: [72, 72.5],
          pN: [45.5, 60.5],
          pF: [45.5, 70.5],
          aN: [[59, 51], [52, 60]],
          aF: [[72.6, 85], [81, 85.5]],
          lN: [[28, 63.5], [10.5, 65.5], [7, 64]],
          lF: [[28.5, 76.5], [12, 79], [9, 81.5]]
        }
      ],
      props: [
        { t: "box", x: 2, y: 70, w: 21, h: 4 },
        { t: "line", a: [4.5, 74], b: [4.5, 90], w: 2 }
      ]
    },
    // --- On the back (head right) --------------------------------------------------
    "hollow-body-hold": {
      frames: [
        { h: [83, 76.5], n: [74, 79], p: SUP_P, aN: [[84.5, 73], [95, 67.5]], aF: [[84, 71.5], [94, 65]], lN: [[32.5, 79.5], [15, 75], [7.5, 72.5]], lF: [[32.3, 78], [14.6, 72.5], [7, 70]] }
      ]
    },
    // The same banana, rocked toward the shoulders and then toward the hips.
    "hollow-rocks": {
      frames: [
        { h: [84.5, 80], n: [75, 82.5], p: [50.5, 81], aN: [[86.5, 79], [97, 73.5]], aF: [[86, 77.5], [96, 71]], lN: [[33.5, 74.5], [17, 67], [10, 63.5]], lF: [[33.5, 73], [17, 64.5], [10, 61]] },
        { h: [81.5, 68], n: [73.5, 73], p: [51, 84], aN: [[82, 64.5], [90, 55.5]], aF: [[81, 63.5], [88, 54]], lN: [[33, 82], [15, 79.5], [7.5, 78]], lF: [[33, 80.5], [15, 77], [7.5, 75.5]] }
      ]
    },
    // Opposite arm and leg reach away, back to tabletop, then the other pair.
    "dead-bug": {
      frames: [
        { ...DEAD_BUG_TABLE, aN: [[86, 78], [96.5, 73]], lF: [[32.5, 80], [15, 76.5], [7.5, 74]] },
        DEAD_BUG_TABLE,
        { ...DEAD_BUG_TABLE, aF: [[86, 76.5], [96, 70.5]], lN: [[32.5, 81], [15, 78], [7.5, 75.5]] }
      ],
      key: 0
    },
    "bicycle-crunches": {
      frames: [
        { h: [80, 68.5], n: [72, 74], p: SUP_P, aN: [[69, 62.5], [81.5, 65]], aF: [[80, 62], [85, 70]], lN: [[58, 68], [40.5, 66], [33.5, 63]], lF: [[32.5, 80], [15, 76.5], [7.5, 74]], z: ["aF", "lF", "torso", "lN", "head", "aN"] },
        { h: [80, 68.5], n: [72, 74], p: SUP_P, aN: [[77, 63], [84, 70]], aF: [[68, 63.5], [80, 64]], lN: [[32.5, 81], [15, 78], [7.5, 75.5]], lF: [[59, 67.5], [41.5, 64.5], [34.5, 61.5]], z: ["aF", "lF", "torso", "lN", "head", "aN"] }
      ],
      key: 0
    },
    "leg-raises": {
      frames: [
        { h: SUP_H, n: SUP_N, p: SUP_P, aN: ARM_BY_SIDE, lN: [[32.2, 81.5], [14.5, 79.5], [7, 77.5]], lF: [[32.2, 80], [14.5, 77], [7, 75]], z: Z_SUPINE },
        { h: SUP_H, n: SUP_N, p: SUP_P, aN: ARM_BY_SIDE, lN: [[39.7, 68.7], [29.4, 54], [25, 47.5]], lF: [[41, 68], [31.5, 52.8], [27.5, 46]], z: Z_SUPINE }
      ]
    },
    "reverse-crunch": {
      frames: [
        { h: SUP_H, n: SUP_N, p: SUP_P, aN: ARM_BY_SIDE, lN: [[50, 65.5], [32, 66], [30, 58.5]], lF: [[52, 65.5], [34, 65], [32, 57.5]], z: Z_SUPINE },
        { h: SUP_H, n: SUP_N, p: [53, 75.5], aN: ARM_BY_SIDE, lN: [[64, 61.5], [46.5, 58], [44, 51]], lF: [[66, 61.5], [48.5, 57], [46, 50]], z: Z_SUPINE }
      ]
    },
    "v-ups": {
      frames: [
        { h: [82.5, 82], n: [73, 83.5], p: [48, 83.5], aN: [[85, 84.5], [97, 85]], aF: [[85, 83], [97, 83]], lN: [[30, 84.5], [12, 85], [9, 78]], lF: [[30, 83.5], [12, 83.5], [9, 76.5]] },
        { h: [70, 55], n: [64.5, 63], p: [48, 82.5], aN: [[53, 59.5], [41.5, 56]], aF: [[53.5, 58], [42, 54]], lN: [[36.5, 68.5], [25, 54.5], [20.5, 48]], lF: [[37.5, 67.5], [26.5, 53], [22, 46.5]] }
      ]
    },
    "flutter-kicks": {
      frames: [
        { h: SUP_H, n: SUP_N, p: SUP_P, aN: [[63, 85], [52, 86]], lN: [[33.5, 76], [17.5, 67.5], [10.5, 64.5]], lF: [[32.2, 81.5], [14.5, 79.5], [7, 77.5]], z: Z_SUPINE },
        { h: SUP_H, n: SUP_N, p: SUP_P, aN: [[63, 85], [52, 86]], lN: [[32.2, 81.5], [14.5, 79.5], [7, 77.5]], lF: [[33.5, 76], [17.5, 67.5], [10.5, 64.5]], z: Z_SUPINE }
      ],
      key: 0
    },
    // Side view (the front view piles torso, knees and arms into one blob): seated, leaning
    // back, feet off the floor. The clasped hands touch down beside the near hip, then
    // swing across to the far side, where they show behind the back.
    // --- Face down / all fours ------------------------------------------------------
    "superman-hold": {
      frames: [
        { h: [79.5, 68], n: [72, 76.5], p: [48, 83.5], aN: [[83.5, 74.5], [95, 71.5]], aF: [[83.5, 72.5], [95, 68.5]], lN: [[30.5, 80], [13, 75.5], [5.5, 73.5]], lF: [[30.5, 78.5], [13.2, 73], [5.8, 71]] }
      ]
    },
    // One arm and the opposite leg reach out, back to all fours, then the other pair.
    "bird-dog": {
      frames: [
        { ...ALL_FOURS, aN: [[83.5, 64.5], [95.5, 64.5]], lF: [[29, 66.5], [11, 66.5], [4.5, 70.5]] },
        ALL_FOURS,
        { ...ALL_FOURS, aF: [[85, 63], [97, 62.5]], lN: [[29, 67], [11, 67], [4.5, 71]] }
      ],
      key: 0
    },
    // --- Standing / equipment -------------------------------------------------------
    "tricep-dips-chair": {
      frames: [
        { h: [36, 26.5], n: [35, 36], p: [38, 60], aN: [[34, 48], [33, 59.5]], aF: [[32, 48], [31, 59.5]], lN: [[51.4, 72], [64.8, 84], [68, 77]], lF: [[53.4, 72], [66.8, 84], [70, 77]] },
        { h: [37, 37.5], n: [36, 47], p: [40, 71.5], aN: [[24.5, 51], [33, 59.5]], aF: [[22.5, 51], [31, 59.5]], lN: [[57.5, 67.6], [64.8, 84], [68, 77]], lF: [[59.5, 67.6], [66.8, 84], [70, 77]] }
      ],
      props: [
        { t: "box", x: 12, y: 62, w: 22, h: 4 },
        { t: "line", a: [14, 66], b: [14, 90] },
        { t: "line", a: [32, 66], b: [32, 90] },
        { t: "line", a: [13, 62], b: [13, 34] }
      ]
    },
    // Band anchored at the side; hands at the chest, then pressed straight out (toward the viewer).
    "pallof-press": {
      frames: [
        { ...FRONT_STAND, aN: [[62.5, 40], [52, 40]], aF: [[37.5, 40], [48, 40]] },
        { ...FRONT_STAND, aN: [[54.5, 35.5], [51, 43]], aF: [[45.5, 35.5], [49, 43]] }
      ],
      props: [{ t: "line", a: [6, 90], b: [6, 28], w: 2.4 }],
      band: [[6, 41], "wF"]
    },
    // Side view so the walk is visible: tall, arms long, a weight in each hand.
    "farmers-carry": {
      frames: [
        { h: [50, 16], n: [50, 26], p: [50, 51], aN: [[51.5, 38], [52.5, 50]], aF: [[48, 38], [46.5, 50]], lN: [[57, 67.5], [62, 84.5], [69.5, 82]], lF: [[45, 68], [35.5, 82.5], [41, FL2]] },
        { h: [50, 16], n: [50, 26], p: [50, 51], aN: [[51.5, 38], [52.5, 50]], aF: [[48, 38], [46.5, 50]], lN: [[45, 68], [35.5, 82.5], [41, FL2]], lF: [[57, 67.5], [62, 84.5], [69.5, 82]] }
      ],
      weights: "both",
      key: 0
    },
    "bent-over-rows": {
      frames: [
        { h: [62, 29], n: [54, 34.5], p: [35, 50.5], aN: [[54.5, 46.5], [55, 58.5]], aF: [[56.5, 46.5], [57.5, 58.5]], lN: [[41, 67.5], [38, 85], [46, FL2]], lF: [[43, 67.5], [40, 85], [48, FL2]] },
        { h: [62, 29], n: [54, 34.5], p: [35, 50.5], aN: [[43.5, 37], [46.5, 49]], aF: [[45.5, 36], [49, 48]], lN: [[41, 67.5], [38, 85], [46, FL2]], lF: [[43, 67.5], [40, 85], [48, FL2]] }
      ],
      weights: "both"
    },
    "shoulder-press": {
      frames: [
        { ...FRONT_STAND, aN: [[68, 39], [68.5, 27]], aF: [[32, 39], [31.5, 27]] },
        { ...FRONT_STAND, aN: [[61, 17.5], [62, 6]], aF: [[39, 17.5], [38, 6]] }
      ],
      weights: "both"
    }
  };

  // ../../src/lib/exercise-figures/upper.ts
  var FL3 = 86;
  var BAR = 18;
  var BAR_FLOOR = 99;
  var mir = (q) => [100 - q[0], q[1]];
  function onBar(sy, hy, elbow, o = {}) {
    const py = o.py ?? sy + 20;
    const wrist = o.wrist ?? [33, BAR];
    return {
      h: [50, hy],
      n: [50, sy],
      p: [50, py],
      sN: [42, sy],
      sF: [58, sy],
      pN: [44.5, py],
      pF: [55.5, py],
      aN: [elbow, wrist],
      aF: o.aF ?? [mir(elbow), mir(wrist)],
      lN: [[44.5, py + 13], [44.5, py + 25], [43.5, py + 28.5]],
      lF: [[55.5, py + 13], [55.5, py + 25], [56.5, py + 28.5]]
    };
  }
  var DEAD_HANG = onBar(34, 25, [37.5, 26]);
  var CHIN_OVER = onBar(17.5, 8, [37.5, 25.5]);
  var BAR_PROP = [{ t: "line", a: [22, BAR], b: [78, BAR], w: 2.4, front: true }];
  var STAND2 = { h: [48, 16], n: [48, 26], p: [47, 51], aN: [[49, 39], [50, 51]], aF: [[47, 39], [48, 51]], lN: [[47, 69], [46, FL3 - 1], [54, FL3]], lF: [[48, 69], [48, FL3 - 1], [56, FL3]] };
  var FRONT2 = {
    h: [50, 16],
    n: [50, 26],
    p: [50, 51],
    sN: [42, 27],
    sF: [58, 27],
    pN: [45, 51],
    pF: [55, 51],
    aN: [[39.5, 39], [39, 51]],
    aF: [[60.5, 39], [61, 51]],
    lN: [[44, 69], [43.5, 84.5], [40.5, 86]],
    lF: [[56, 69], [56.5, 84.5], [59.5, 86]]
  };
  var ARMS_FRONT = ["lF", "torso", "lN", "aF", "aN", "head"];
  var SEAT = { h: [52.5, 33.5], n: [49, 42.5], p: [40, 66], lN: [[58, 67], [58, FL3 - 1], [66, FL3]], lF: [[60, 66.5], [60.5, FL3 - 1], [68.5, FL3]] };
  var SEAT_BOX = [{ t: "box", x: 28, y: 71, w: 22, h: 19 }];
  var PRONE_TOP = {
    h: [50, 22],
    n: [50, 31],
    p: [50, 56],
    sN: [42, 32],
    sF: [58, 32],
    pN: [45.5, 56],
    pF: [54.5, 56],
    lN: [[46, 74], [46.5, 91], [46, 97]],
    lF: [[54, 74], [53.5, 91], [54, 97]]
  };
  var SIT = { h: [26.5, 47.5], n: [27, 57], p: [30, 81.5], aN: [[32, 68], [42, 75]], aF: [[33, 67.5], [43, 74]], lN: [[48, 82.5], [66, 83.5], [73, 80]], lF: [[43, 69], [50, FL3 - 1], [58, FL3]] };
  var UPPER2 = {
    hang: {
      floor: BAR_FLOOR,
      props: [{ t: "box", x: 34, y: 11, w: 32, h: 8 }],
      frames: [onBar(37, 28, [39.5, 28.5], { wrist: [40, 20], py: 57 })]
    },
    "pull-ups": { floor: BAR_FLOOR, props: BAR_PROP, frames: [DEAD_HANG, CHIN_OVER] },
    "negative-pull-ups": { floor: BAR_FLOOR, props: BAR_PROP, frames: [CHIN_OVER, DEAD_HANG] },
    "lock-off": {
      floor: BAR_FLOOR,
      props: BAR_PROP,
      frames: [{ ...onBar(20.5, 11, [35.6, 27.1], { wrist: [37, BAR], aF: [[60.5, 29.5], [61.5, 38.5]] }), z: ["lF", "torso", "lN", "aF", "aN", "head"] }]
    },
    "scapular-pulls": {
      floor: BAR_FLOOR,
      props: BAR_PROP,
      frames: [
        { ...onBar(34, 28.5, [37.5, 26], { py: 55 }) },
        { ...onBar(34, 23.5, [37.5, 26], { py: 51 }), n: [50, 33] }
      ]
    },
    "inverted-rows": {
      props: [{ t: "line", a: [58.2, 90], b: [58.2, 46.9] }, { t: "circle", c: [58.2, 46.9], r: 1.8, front: true }],
      frames: [
        { h: [81.8, 61], n: [72.9, 64.3], p: [49.8, 72.7], aN: [[65.5, 55.6], [58.2, 46.9]], aF: [[66.5, 55.1], [59, 46.5]], lN: [[32.9, 78.8], [16, 85], [18, 77]], lF: [[34.9, 78.3], [18, 85], [20, 77]] },
        { h: [75.2, 41.8], n: [67.75, 47.7], p: [48.4, 62.8], aN: [[62.1, 58.3], [58.2, 46.9]], aF: [[63.3, 57.8], [59, 46.5]], lN: [[34.2, 73.9], [20, 85], [24, 78]], lF: [[36.2, 73.4], [22, 85], [26, 78]] }
      ]
    },
    "band-pull-aparts": {
      band: ["wN", "wF"],
      frames: [
        { ...FRONT2, aN: [[39, 27.5], [36, 28]], aF: [[61, 27.5], [64, 28]], z: ARMS_FRONT },
        { ...FRONT2, aN: [[30, 27.5], [18, 28]], aF: [[70, 27.5], [82, 28]], z: ARMS_FRONT }
      ]
    },
    "face-pulls": {
      band: [[92, 18], "wN"],
      props: [{ t: "line", a: [92, 90], b: [92, 12], w: 2 }],
      frames: [
        { ...STAND2, aN: [[58, 24], [69.5, 20.5]], aF: [[59, 23], [70.5, 19.5]] },
        { ...STAND2, aN: [[41.5, 24.5], [53.5, 20]], aF: [[41, 23.5], [53, 18.5]], z: ["aF", "lF", "torso", "lN", "head", "aN"] }
      ]
    },
    "shoulder-external-rotation": {
      band: ["wN", "wF"],
      frames: [
        { ...FRONT2, aN: [[41, 39], [44, 41.5]], aF: [[59, 39], [56, 41.5]], z: ARMS_FRONT },
        { ...FRONT2, aN: [[41, 39], [29, 40]], aF: [[59, 39], [71, 40]], z: ARMS_FRONT }
      ]
    },
    "wall-slides": {
      props: [{ t: "box", x: 20, y: 3, w: 60, h: 87 }],
      frames: [
        { ...FRONT2, aN: [[30, 28], [30, 16]], aF: [[70, 28], [70, 16]], z: ARMS_FRONT },
        { ...FRONT2, aN: [[36, 16.6], [30, 6.2]], aF: [[64, 16.6], [70, 6.2]], z: ARMS_FRONT }
      ]
    },
    "ytw-raises": {
      floor: null,
      frames: [
        { ...PRONE_TOP, aN: [[35.5, 22], [29, 12]], aF: [[64.5, 22], [71, 12]], z: ARMS_FRONT },
        { ...PRONE_TOP, aN: [[30, 32], [18, 32]], aF: [[70, 32], [82, 32]], z: ARMS_FRONT },
        { ...PRONE_TOP, aN: [[31.5, 38], [28, 27]], aF: [[68.5, 38], [72, 27]], z: ARMS_FRONT }
      ]
    },
    "wrist-curls": {
      props: SEAT_BOX,
      weights: "N",
      frames: [
        { ...SEAT, aN: [[61, 61], [63, 65.6]], aF: [[47, 54.5], [56, 61]] },
        { ...SEAT, aN: [[61, 61], [63.5, 56.7]], aF: [[47, 54.5], [56, 61]] }
      ]
    },
    "reverse-wrist-curls": {
      props: SEAT_BOX,
      weights: "N",
      frames: [
        { ...SEAT, aN: [[61, 61], [62, 65.9]], aF: [[47, 54.5], [56, 61]] },
        { ...SEAT, aN: [[61, 61], [65.3, 58.5]], aF: [[47, 54.5], [56, 61]] }
      ]
    },
    // --- Mobility / warm-up / recovery -------------------------------------------
    "calf-stretch-wall": {
      props: [{ t: "line", a: [83, 90], b: [83, 8], w: 2 }],
      frames: [
        { h: [64.5, 24.7], n: [59.9, 33.2], p: [48.6, 55.5], aN: [[70.5, 39.5], [79.5, 37]], aF: [[71, 37.5], [79.5, 34.5]], lN: [[38.3, 70.2], [28, FL3 - 1], [36, FL3]], lF: [[62.4, 67], [62, FL3 - 1], [70, FL3]] }
      ]
    },
    "couch-stretch": {
      props: [{ t: "line", a: [18.5, 90], b: [18.5, 20], w: 2 }],
      frames: [
        { h: [36, 34], n: [35, 43.5], p: [33, 68.5], aN: [[40, 54.5], [49, 62]], aF: [[41, 53.5], [50, 61]], lN: [[26, 85.5], [24, 67.5], [23.5, 59.5]], lF: [[51, 67.5], [51, FL3 - 1], [59, FL3]] }
      ]
    },
    "quad-stretch-standing": {
      frames: [
        { ...STAND2, aN: [[41.5, 36.5], [36, 48.5]], aF: [[53, 37], [60, 45]], lN: [[44, 68.7], [36, 52.6], [34.5, 44.8]], lF: [[48, 69], [48, FL3 - 1], [56, FL3]] }
      ]
    },
    "worlds-greatest-stretch": {
      frames: [
        { h: [79, 57], n: [71, 62.2], p: [49.5, 75], aN: [[67, 74], [63, 85.5]], aF: [[70.5, 50], [70, 38]], lN: [[32.5, 80], [15.5, 83.5], [13, 86.5]], lF: [[66, 68], [66, FL3 - 1], [74, FL3]] }
      ]
    },
    "knee-to-wall-ankle": {
      props: [{ t: "line", a: [81, 90], b: [81, 14], w: 2 }],
      frames: [
        { h: [57, 33], n: [55, 42.5], p: [50, 67], aN: [[66.5, 42], [78, 42]], aF: [[67, 40.5], [78, 40]], lN: [[67, 69], [64, FL3 - 1], [72, FL3]], lF: [[52, 85], [34, 85], [26, 86]] },
        { h: [63.5, 34], n: [62, 43.5], p: [58, 68], aN: [[71, 50], [78, 42]], aF: [[71.5, 48], [78, 40]], lN: [[76, 72], [64, FL3 - 1], [72, FL3]], lF: [[52, 85], [34, 85], [26, 86]] }
      ]
    },
    "kneeling-hip-flexor-stretch": {
      frames: [
        { h: [47.5, 35], n: [47, 44.5], p: [46, 69.5], aN: [[53, 55], [60, 63]], aF: [[54, 54], [61, 62]], lF: [[36, 84.5], [18, 85.5], [11, 86.5]], lN: [[63.5, 67.3], [62, FL3 - 1], [70, FL3]] }
      ]
    },
    "chest-stretch-doorway": {
      props: [{ t: "line", a: [26.5, 90], b: [26.5, 5], w: 2 }, { t: "line", a: [74, 90], b: [74, 5], w: 2 }, { t: "line", a: [26.5, 5], b: [74, 5], w: 2 }],
      frames: [{ ...FRONT2, aN: [[30, 28], [30, 16]], z: ARMS_FRONT }]
    },
    "foam-roll-quads": {
      props: [{ t: "circle", c: [44, 84.9], r: 4.5 }],
      frames: [
        { h: [83, 69], n: [74.5, 73], p: [50, 74.5], aN: [[78, 85], [89, 85.5]], aF: [[79.5, 84.5], [90.5, 85]], lN: [[32, 75], [14, 77], [6.5, 80]], lF: [[33, 73.5], [15, 75], [7.5, 78]] },
        { h: [91, 69], n: [82.5, 73], p: [58, 74.5], aN: [[78, 85], [89, 85.5]], aF: [[79.5, 84.5], [90.5, 85]], lN: [[40, 75], [22, 77], [14.5, 80]], lF: [[41, 73.5], [23, 75], [15.5, 78]] }
      ]
    },
    "foam-roll-calves": {
      props: [{ t: "circle", c: [66, 84.9], r: 4.5 }],
      frames: [
        { h: [17, 52.5], n: [18, 62], p: [38, 77], aN: [[18, 74], [18, 85.5]], aF: [[20, 74], [20.5, 85.5]], lF: [[56, 76], [74, 75.5], [76, 67.5]], lN: [[56, 73.5], [73.5, 71], [76.5, 63.5]] },
        { h: [23, 53], n: [24, 62.5], p: [44, 77], aN: [[20.5, 74], [18, 85.5]], aF: [[22.5, 74], [20.5, 85.5]], lF: [[62, 76], [80, 75.5], [82, 67.5]], lN: [[62, 73.5], [79.5, 71], [82.5, 63.5]] }
      ]
    },
    "arm-circles": {
      loop: "cycle",
      frames: [
        { ...STAND2, aN: [[60, 26], [72, 26]], aF: [[60, 24.5], [72, 24]] },
        { ...STAND2, aN: [[48, 15], [48.5, 4.5]], aF: [[49.5, 15], [50.5, 4.5]] },
        { ...STAND2, aN: [[37.5, 32], [27, 38]], aF: [[37, 30.5], [26.5, 36]] }
      ]
    },
    "hip-circles": {
      loop: "cycle",
      frames: [
        { h: [50, 16], n: [50, 26], p: [44, 51], sN: [42, 27], sF: [58, 27], pN: [39, 51], pF: [49, 51], aN: [[32.5, 36.5], [36, 49]], aF: [[62.5, 39.5], [52.5, 49]], lN: [[37.5, 68], [38, 84.5], [35, 86]], lF: [[55.5, 67.7], [62, 84.5], [65, 86]], z: ARMS_FRONT },
        { h: [50, 16], n: [50, 26], p: [50, 52], sN: [42, 27], sF: [58, 27], pN: [45, 52], pF: [55, 52], aN: [[34.5, 38], [41.5, 49.5]], aF: [[65.5, 38], [58.5, 49.5]], lN: [[41.5, 68.5], [38, 84.5], [35, 86]], lF: [[58.5, 68.5], [62, 84.5], [65, 86]], z: ARMS_FRONT },
        { h: [50, 16], n: [50, 26], p: [56, 51], sN: [42, 27], sF: [58, 27], pN: [51, 51], pF: [61, 51], aN: [[37.5, 39.5], [47.5, 49]], aF: [[67.5, 36.5], [64, 49]], lN: [[44.5, 67.7], [38, 84.5], [35, 86]], lF: [[62.5, 68], [62, 84.5], [65, 86]], z: ARMS_FRONT }
      ]
    },
    "torso-twists": {
      frames: [
        { ...FRONT2, h: [48.5, 16], sN: [45.5, 27], sF: [54.5, 27], aN: [[40, 29.5], [42.5, 31]], aF: [[60.5, 29.5], [45.5, 32]], lN: [[42, 69], [39, 84.5], [36, 86]], lF: [[58, 69], [61, 84.5], [64, 86]], z: ARMS_FRONT },
        { ...FRONT2, aN: [[34, 29], [43, 31.5]], aF: [[66, 29], [57, 31.5]], lN: [[42, 69], [39, 84.5], [36, 86]], lF: [[58, 69], [61, 84.5], [64, 86]], z: ARMS_FRONT },
        { ...FRONT2, h: [51.5, 16], sN: [45.5, 27], sF: [54.5, 27], aN: [[39.5, 29.5], [54.5, 32]], aF: [[60, 29.5], [57.5, 31]], lN: [[42, 69], [39, 84.5], [36, 86]], lF: [[58, 69], [61, 84.5], [64, 86]], z: ARMS_FRONT }
      ]
    },
    "cat-cow": {
      frames: [
        { h: [77, 71], n: [70, 62], p: [45.5, 67.5], sN: [70, 62], sF: [62, 55.5], pF: [52, 57], pN: [45.5, 67.5], aN: [[70, 74], [70, 86]], lN: [[44, 85.5], [26, 86], [19, 86.5]] },
        { h: [79.5, 55.5], n: [70, 62.5], p: [45.5, 66.5], sN: [70, 62.5], sF: [62, 72.5], pF: [53, 74], pN: [45.5, 66.5], aN: [[70, 74], [70, 86]], lN: [[44, 85.5], [26, 86], [19, 86.5]] }
      ]
    },
    // Ankle band drills: the whole lower body, the band pulling the way the foot resists.
    "band-dorsiflexion": {
      band: [[96, 84], "tN"],
      props: [{ t: "line", a: [96, 90], b: [96, 78], w: 2 }],
      frames: [
        { ...SIT, lN: [[48, 82.5], [66, 83.5], [73, 80]] },
        { ...SIT, lN: [[48, 82.5], [66, 83.5], [64.5, 75.7]] }
      ]
    },
    // Open book, seen from directly above: lying on one side on a mat (head at
    // the left), knees bent and stacked in front. The top arm sweeps from the
    // bottom arm all the way over to the floor behind; the knees don't move.
    "thoracic-rotation": {
      floor: null,
      props: [{ t: "box", x: 6, y: 22, w: 84, h: 56 }],
      frames: [
        { h: [17, 50], n: [26, 50], p: [51, 50], aF: [[26, 62], [26, 74]], aN: [[28, 62], [29, 74]], lF: [[52, 67], [70, 67], [78, 67]], lN: [[54, 66], [72, 66], [80, 66]] },
        { h: [17, 49], n: [26, 50], p: [51, 50], aF: [[26, 62], [26, 74]], aN: [[27, 38], [27, 26]], lF: [[52, 67], [70, 67], [78, 67]], lN: [[54, 66], [72, 66], [80, 66]] }
      ]
    }
  };

  // ../../src/lib/exercise-figures/yoga.ts
  var FL4 = 86;
  var shinBack = (kx, dx = 0) => [[kx + dx, 85], [kx - 18 + dx, 85.5], [kx - 26 + dx, FL4]];
  var ALL_FOURS2 = {
    h: [77, 62],
    n: [68, 62.5],
    p: [43, 67],
    aN: [[68, 74.5], [68, FL4]],
    aF: [[70, 74.5], [70, FL4]],
    lN: shinBack(43),
    lF: shinBack(43, 2.5)
  };
  var WARRIOR_LEGS = {
    p: [51, 66],
    pN: [56, 66],
    pF: [46, 66],
    lN: [[74, 67], [74, 85], [82, FL4]],
    lF: [[31.5, 75.5], [17, 85], [12, 86.5]]
  };
  var YOGA = {
    // --- Floor, side view ---------------------------------------------------------
    "downward-dog": {
      frames: [{
        h: [68.5, 79],
        n: [63, 71],
        p: [43.5, 55],
        aN: [[72.5, 78.5], [82, FL4]],
        aF: [[74.5, 78.5], [84, FL4]],
        lN: [[33.5, 70], [24, 85], [32, FL4]],
        lF: [[35.5, 70], [26.5, 85], [34.5, FL4]]
      }]
    },
    "childs-pose": {
      frames: [{
        h: [67, 80.5],
        n: [58, 77],
        p: [34, 76],
        aN: [[70, 83], [82, FL4]],
        aF: [[72, 82.5], [84, 85.5]],
        lN: [[51, 85], [33, 85.5], [25, FL4]],
        lF: [[53, 85], [35, 85.5], [27, FL4]]
      }]
    },
    "cat-pose": {
      // The torso is drawn as a triangle (shoulder, mid-back, pelvis) so the spine visibly rounds UP; the far arm sits exactly behind the near one.
      frames: [{ h: [72.5, 71.5], n: [68, 62], p: [43, 67], sN: [68, 62], sF: [55.5, 55.5], aN: [[68, 74], [68, FL4]], lN: shinBack(43), lF: shinBack(43, 2.5) }]
    },
    "cow-pose": {
      // Same trick, the other way: the belly drops, head and tail lift.
      frames: [{ h: [76, 55], n: [68, 63.5], p: [43, 66], sN: [68, 63.5], sF: [56, 71], aN: [[68, 75], [68, FL4]], lN: shinBack(43), lF: shinBack(43, 2.5) }]
    },
    "upward-dog": {
      frames: [{
        h: [71, 53],
        n: [68, 62],
        p: [48, 77],
        aN: [[68.5, 74], [69, FL4]],
        aF: [[70.5, 74], [71, FL4]],
        lN: [[30.5, 81.5], [13, 85], [5, FL4]],
        lF: [[31.5, 81], [14, 84.5], [6, 85.5]]
      }]
    },
    "sphinx-pose": {
      frames: [{
        h: [75, 64],
        n: [71, 73],
        p: [48, 83.5],
        aN: [[72, 85], [84, FL4]],
        aF: [[74, 84.5], [86, 85.5]],
        lN: [[30, 84.5], [12, 85.5], [5, FL4]],
        lF: [[30, 84], [13, 85], [6, 85.5]]
      }]
    },
    "puppy-pose": {
      frames: [{
        h: [71.5, 80.5],
        n: [63, 77],
        p: [40, 67],
        aN: [[75, 81.5], [87, 85.5]],
        aF: [[76.5, 81], [88.5, 85]],
        lN: shinBack(40),
        lF: shinBack(40, 2.5)
      }]
    },
    savasana: {
      frames: [{
        h: [86, 82],
        n: [76.5, 83.5],
        p: [51.5, 83.5],
        aN: [[65, 85], [53, FL4]],
        lN: [[33.5, 84.5], [15.5, 85.5], [11, 79.5]],
        lF: [[34, 84], [17, 85], [13.5, 78.5]],
        z: ["lF", "torso", "lN", "aN", "head"]
      }]
    },
    "legs-up-the-wall": {
      props: [{ t: "line", a: [66.5, 90], b: [66.5, 32] }],
      frames: [{
        h: [21, 82],
        n: [30.5, 83.5],
        p: [55.5, 83.5],
        aN: [[42, 85], [53, FL4]],
        lN: [[60, 66], [61, 48], [53.5, 46.5]],
        lF: [[60.5, 66], [61.5, 47], [54, 44.5]],
        z: ["lF", "torso", "lN", "aN", "head"]
      }]
    },
    // --- Lunges, side view ----------------------------------------------------------
    "low-lunge": {
      frames: [{
        h: [51, 37.5],
        n: [50, 47],
        p: [48, 72],
        aN: [[51, 35], [52, 23]],
        aF: [[53, 35], [54.5, 23]],
        lN: [[65.5, 68], [65, 85.5], [73, FL4]],
        lF: [[36, 85], [18, 85.5], [10, FL4]]
      }]
    },
    "high-lunge": {
      frames: [{
        h: [50, 32.5],
        n: [49, 42],
        p: [48, 67],
        aN: [[50, 30], [51, 18]],
        aF: [[52, 30], [53.5, 18]],
        lN: [[66, 67.5], [66, 85.5], [74, FL4]],
        lF: [[32, 75], [15, 80.5], [19.5, FL4]]
      }]
    },
    "warrior-one": {
      frames: [{
        h: [50, 32.5],
        n: [49, 42],
        p: [47, 67],
        aN: [[51.5, 30], [51, 18]],
        aF: [[49, 30], [51, 18]],
        lN: [[65, 67.5], [65, 85.5], [73, FL4]],
        lF: [[32.5, 77], [19, 85.5], [25, FL4]]
      }]
    },
    "lizard-pose": {
      frames: [{
        h: [77, 70.5],
        n: [68, 74],
        p: [44, 72],
        aN: [[70, 85], [82, FL4]],
        aF: [[72, 84.5], [84, 85.5]],
        lN: [[60, 64], [62, 85], [70, FL4]],
        lF: [[27, 77.5], [10, 81.5], [13.5, FL4]],
        z: ["lF", "aF", "aN", "torso", "lN", "head"]
      }]
    },
    "pigeon-pose": {
      frames: [{
        h: [59.5, 43.5],
        n: [57, 53],
        p: [50, 77],
        aN: [[59.5, 65], [62.5, 77]],
        aF: [[62, 65], [66, 77]],
        lN: [[66.5, 84.5], [52, 85.5], [45, FL4]],
        lF: [[32.5, 82], [14.5, 85.5], [6.5, FL4]],
        z: ["lF", "aF", "aN", "torso", "lN", "head"]
      }]
    },
    // --- Seated / kneeling, side view ------------------------------------------------
    "seated-twist": {
      frames: [{
        h: [41, 47.5],
        n: [40, 57],
        p: [40, 82],
        sN: [33.5, 57.5],
        sF: [47, 56.5],
        aN: [[30, 70.5], [26.5, 84.5]],
        aF: [[53.5, 66], [55, 54]],
        lN: [[52, 68.5], [58, 85.5], [66, FL4]],
        lF: [[58, 83.5], [76, 85], [78.5, 77.5]],
        z: ["lF", "aN", "torso", "lN", "aF", "head"]
      }]
    },
    "boat-pose": {
      frames: [{
        h: [31, 51.5],
        n: [34, 61],
        p: [48, 82],
        aN: [[46, 62.5], [58, 64]],
        aF: [[46.5, 60.5], [58.5, 61.5]],
        lN: [[62, 70.5], [76, 59], [82.5, 54.5]],
        lF: [[63, 69], [77, 57], [83, 52]]
      }]
    },
    "chair-pose": {
      frames: [{
        h: [48.5, 30.5],
        n: [47, 40],
        p: [37, 63],
        aN: [[53.5, 30], [59.5, 19.5]],
        aF: [[55.5, 30.5], [62, 20.5]],
        lN: [[54, 69], [46, 85], [54, FL4]],
        lF: [[55.5, 68.5], [48, 85], [56, FL4]]
      }]
    },
    // --- Standing, front view ---------------------------------------------------------
    "mountain-pose": {
      frames: [{
        h: [50, 18],
        n: [50, 28],
        p: [50, 53],
        sN: [58, 28],
        sF: [42, 28],
        pN: [55.5, 53],
        pF: [44.5, 53],
        aN: [[63.5, 40], [65, 52]],
        aF: [[36.5, 40], [35, 52]],
        lN: [[55, 70], [54, 85], [58, 86.5]],
        lF: [[45, 70], [46, 85], [42, 86.5]],
        z: ["torso", "lF", "lN", "aF", "aN", "head"]
      }]
    },
    "tree-pose": {
      frames: [{
        h: [50, 18],
        n: [50, 28],
        p: [50, 53],
        sN: [58, 28],
        sF: [42, 28],
        pN: [55, 53],
        pF: [45, 53],
        aN: [[62, 40], [51.5, 37]],
        aF: [[38, 40], [48.5, 37]],
        lF: [[46, 70], [47, 85], [43, 86.5]],
        lN: [[72, 59], [52, 62.5], [49, 70]],
        z: ["torso", "lF", "lN", "aF", "aN", "head"]
      }]
    },
    "garland-pose": {
      frames: [{
        h: [50, 39],
        n: [50, 49],
        p: [50, 73],
        sN: [58, 49],
        sF: [42, 49],
        pN: [55, 73],
        pF: [45, 73],
        aN: [[62.5, 61], [51.5, 57]],
        aF: [[37.5, 61], [48.5, 57]],
        lN: [[67, 65], [62, 84.5], [68, 86.5]],
        lF: [[33, 65], [38, 84.5], [32, 86.5]],
        z: ["torso", "lF", "lN", "aF", "aN", "head"]
      }]
    },
    "wide-leg-forward-fold": {
      frames: [{
        h: [50, 79.5],
        n: [50, 70],
        p: [50, 54],
        sN: [58, 70],
        sF: [42, 70],
        pN: [55, 54],
        pF: [45, 54],
        aN: [[62, 77], [58, FL4]],
        aF: [[38, 77], [42, FL4]],
        lN: [[63.5, 69.5], [72, 85], [77, 86.5]],
        lF: [[36.5, 69.5], [28, 85], [23, 86.5]],
        z: ["lF", "lN", "torso", "aF", "aN", "head"]
      }]
    },
    "warrior-two": {
      frames: [{
        ...WARRIOR_LEGS,
        h: [52, 31],
        n: [51, 41],
        sN: [59, 41],
        sF: [43, 41],
        aN: [[71, 41], [83, 41]],
        aF: [[31, 41], [19, 41]]
      }]
    },
    "reverse-warrior": {
      frames: [{
        ...WARRIOR_LEGS,
        h: [39.5, 33.5],
        n: [44, 42],
        sN: [51.5, 39],
        sF: [37, 45.5],
        aN: [[50, 27], [44, 16.5]],
        aF: [[33.5, 57], [32, 69]],
        z: ["lF", "torso", "lN", "aF", "aN", "head"]
      }]
    },
    "triangle-pose": {
      frames: [{
        h: [83, 47.5],
        n: [73, 49.5],
        p: [50, 57],
        sN: [74, 57],
        sF: [72, 42],
        pN: [54, 60],
        pF: [46, 55],
        aN: [[73, 68.5], [71, 80]],
        aF: [[72, 30], [72, 18]],
        lN: [[63, 72.5], [72, 85], [80, FL4]],
        lF: [[35, 70.5], [24, 85], [19, 86.5]]
      }]
    },
    "extended-side-angle": {
      frames: [{
        ...WARRIOR_LEGS,
        h: [77.5, 43.5],
        n: [70, 50],
        sN: [72.5, 55.5],
        sF: [67, 43],
        aN: [[72, 66], [63, 73]],
        aF: [[76, 34.5], [85.5, 27]]
      }]
    },
    "butterfly-pose": {
      frames: [{
        h: [50, 47],
        n: [50, 57],
        p: [50, 81],
        sN: [58, 57],
        sF: [42, 57],
        pN: [55, 81],
        pF: [45, 81],
        aN: [[61, 69.5], [53, 81]],
        aF: [[39, 69.5], [47, 81]],
        lN: [[72, 83], [53, 85], [50.5, 86.5]],
        lF: [[28, 83], [47, 85], [49.5, 86.5]],
        z: ["torso", "lF", "lN", "aF", "aN", "head"]
      }]
    },
    // --- Tangled ones: views chosen to pull the limbs apart ---------------------------
    "thread-the-needle": {
      // Side view: hips high over the knees, the chest turned so one shoulder and the ear are on the
      // floor, that arm lying under the body, the other hand planted with the elbow up.
      frames: [{
        h: [69, 81.5],
        n: [61, 75],
        p: [40, 67],
        sN: [60, 69],
        sF: [62, 81],
        aF: [[55.5, 84.5], [48, FL4]],
        aN: [[71, 73], [79.5, 85.5]],
        lN: shinBack(40),
        lF: shinBack(40, 2.5),
        z: ["lF", "torso", "lN", "aF", "head", "aN"]
      }]
    },
    "supine-twist": {
      floor: null,
      frames: [{
        h: [48, 14.5],
        n: [50, 24],
        p: [52, 49],
        sN: [58, 24],
        sF: [42, 24],
        pN: [54, 51],
        pF: [51, 46.5],
        aN: [[70, 24], [82, 24.5]],
        aF: [[30, 24], [18, 24.5]],
        lN: [[72, 48], [70, 66], [75, 72]],
        lF: [[70, 42.5], [74, 60], [80, 65]],
        z: ["aF", "torso", "lN", "lF", "aN", "head"]
      }]
    },
    "frog-pose": {
      // From above, face down: thighs straight out to the sides, shins back, forearms forward.
      floor: null,
      frames: [{
        h: [50, 22],
        n: [50, 32],
        p: [50, 57],
        sN: [58, 32],
        sF: [42, 32],
        pN: [55, 57],
        pF: [45, 57],
        aN: [[62, 31], [61, 19]],
        aF: [[38, 31], [39, 19]],
        lN: [[73, 56], [73, 74], [80, 77]],
        lF: [[27, 56], [27, 74], [20, 77]]
      }]
    }
  };

  // ../../src/lib/exercise-figures/trx.ts
  function lean(ankle, deg, foot) {
    const p = polar(ankle, deg, 34);
    const n = polar(p, deg, 25);
    const knee = polar(ankle, deg, 16);
    const toe = polar(ankle, foot, 8);
    return { p, n, h: polar(n, deg, 9.5), lN: [knee, ankle, toe], lF: [[knee[0] + 1.5, knee[1]], [ankle[0] + 2, ankle[1]], [toe[0] + 2, toe[1]]] };
  }
  var both = (n, a) => ({ aN: a, aF: [[a[0][0] + 1, a[0][1] - 1.5], [a[1][0] + 1, a[1][1] - 1.5]] });
  var leaning = (ankle, deg, foot, arms) => {
    const body = lean(ankle, deg, foot);
    return { ...body, ...both(body.n, arms(body.n)) };
  };
  var AHEAD = [90, 4];
  var BEHIND = [8, 4];
  var hands = (from) => ({ from, to: ["wF", "wN"] });
  var feet = (from) => ({ from, to: ["cF", "cN"] });
  var handsDown = (n) => ({ aN: arm(n, [72, FL - 0.5]), aF: arm([n[0] + 1.5, n[1]], [75, FL - 0.5]) });
  var SUSPENDED = { h: [80.5, 58], n: [72, 62.5], p: [47.5, 67.7], ...handsDown([72, 62.5]), lN: legA([47.5, 67.7], 168, 168, 130), lF: legA([47.5, 67.7], 166, 166, 130) };
  var PIKE = { h: [74, 71.5], n: [69.5, 63], p: [52.5, 45], ...handsDown([69.5, 63]), lN: leg([52.5, 45], [27.5, 68], 1, 125), lF: leg([52.5, 45], [29, 69], 1, 125) };
  var TUCK = { h: [81, 58.5], n: [72.5, 62.5], p: [49, 61], ...handsDown([72.5, 62.5]), lN: leg([49, 61], [38, 73], 1, 150), lF: leg([49, 61], [39.5, 74], 1, 150) };
  var TRX = {
    "trx-rows": {
      straps: hands(AHEAD),
      frames: [
        leaning([64, FL - 1], -124, -35, (n) => armA(n, -28, -28)),
        leaning([64, FL - 1], -106, -35, (n) => arm(n, [n[0] + 7, n[1] + 9]))
      ]
    },
    "trx-y-raise": {
      straps: hands(AHEAD),
      frames: [
        leaning([64, FL - 1], -116, -35, (n) => armA(n, -5, -5)),
        leaning([64, FL - 1], -102, -35, (n) => armA(n, -66, -66))
      ]
    },
    "trx-biceps-curl": {
      straps: hands(AHEAD),
      frames: [
        leaning([64, FL - 1], -118, -35, (n) => armA(n, -14, -14)),
        leaning([64, FL - 1], -104, -35, (n) => armA(n, -8, -152))
      ]
    },
    "trx-chest-press": {
      straps: hands(BEHIND),
      frames: [
        leaning([28, FL - 1], -57, 20, (n) => arm(n, [n[0] + 17, n[1] + 16])),
        leaning([28, FL - 1], -43, 20, (n) => arm(n, [n[0] + 5, n[1] + 9]))
      ]
    },
    "trx-triceps-extension": {
      straps: hands(BEHIND),
      frames: [
        leaning([28, FL - 1], -62, 20, (n) => armA(n, -8, -8)),
        leaning([28, FL - 1], -50, 20, (n) => armA(n, 12, -150))
      ]
    },
    "trx-fallout": {
      straps: hands(BEHIND),
      frames: [
        leaning([28, FL - 1], -70, 20, (n) => armA(n, 62, 62)),
        leaning([28, FL - 1], -46, 20, (n) => armA(n, -28, -28))
      ]
    },
    "trx-squats": {
      straps: hands(AHEAD),
      frames: [
        { h: [53, 16], n: [52.5, 26], p: [51, 51], ...both([52.5, 26], arm([52.5, 26], [68, 39])), lN: leg([51, 51], [55, FL - 1]), lF: leg([51, 51], [57, FL - 1]) },
        { h: [43, 38], n: [40, 47], p: [34, 71], ...both([40, 47], arm([40, 47], [63, 46])), lN: leg([34, 71], [55, FL - 1]), lF: leg([34, 71], [57, FL - 1]) }
      ]
    },
    "trx-single-leg-squat": {
      straps: hands(AHEAD),
      frames: [
        { h: [53, 16], n: [52.5, 26], p: [51, 51], ...both([52.5, 26], arm([52.5, 26], [68, 39])), lF: leg([51, 51], [55, FL - 1]), lN: legA([51, 51], 60, 60, -20) },
        { h: [42, 39], n: [39, 48], p: [34, 72.5], ...both([39, 48], arm([39, 48], [62, 47])), lF: leg([34, 72.5], [55, FL - 1]), lN: legA([34, 72.5], -4, -4, -75) }
      ]
    },
    "trx-bulgarian-split-squat": {
      straps: { from: [14, 4], to: ["cF"] },
      frames: [
        { h: [49.5, 18.5], n: [48.5, 28], p: [46, 53], aN: armA([48.5, 28], 100, 20), aF: armA([48.5, 28], 92, 12), lN: leg([46, 53], [58, FL - 1]), lF: leg([46, 53], [18, 66], 1, 190) },
        { h: [52, 34.5], n: [49.5, 43.5], p: [43, 67.5], aN: armA([49.5, 43.5], 95, 5), aF: armA([49.5, 43.5], 87, -3), lN: leg([43, 67.5], [58, FL - 1]), lF: leg([43, 67.5], [18, 66], 1, 190) }
      ]
    },
    "trx-hamstring-curl": {
      straps: feet([72, 4]),
      frames: [
        { h: [14, 81], n: [23.5, 83], p: [47, 76], aN: armA([23.5, 83], 4, 3), aF: armA([23.5, 83], 2, 1), lN: leg([47, 76], [80, 70], 1, -80), lF: leg([47, 76], [81, 71.5], 1, -80), z: ["aF", "lF", "torso", "lN", "aN", "head"] },
        { h: [14, 81], n: [23.5, 83], p: [44.5, 69.5], aN: armA([23.5, 83], 4, 3), aF: armA([23.5, 83], 2, 1), lN: leg([44.5, 69.5], [62, 68], 1, -60), lF: leg([44.5, 69.5], [63.5, 69.5], 1, -60), z: ["aF", "lF", "torso", "lN", "aN", "head"] }
      ]
    },
    "trx-plank": {
      straps: feet([14, 4]),
      frames: [
        { h: [80, 71.5], n: [70.5, 73.5], p: [45.5, 74], aN: [[71, 85.5], [83, 85.5]], aF: [[73, 84.5], [85, 84.5]], lN: legA([45.5, 74], 178, 178, 120), lF: legA([45.5, 74], 176, 176, 120) }
      ]
    },
    "trx-pike": { straps: feet([22, 4]), frames: [SUSPENDED, PIKE] },
    "trx-knee-tucks": { straps: feet([22, 4]), frames: [SUSPENDED, TUCK] },
    "trx-mountain-climbers": {
      straps: feet([22, 4]),
      frames: [
        { ...SUSPENDED, lN: leg([47.5, 67.7], [42, 75], 1, 150) },
        { ...SUSPENDED, lF: leg([47.5, 67.7], [43.5, 76], 1, 150) }
      ]
    }
  };

  // ../../src/lib/exercise-figures/bands.ts
  var both2 = (a) => ({ aN: a, aF: [[a[0][0] + 1.5, a[0][1] - 1], [a[1][0] + 1.5, a[1][1] - 1]] });
  var legs = (hip, x = 47) => ({ lN: leg(hip, [x, FL - 1]), lF: leg(hip, [x + 2, FL - 1]) });
  var TALL = { h: [48.5, 16], n: [48, 26], p: [47, 51], ...legs([47, 51]) };
  var HINGE_P = [38, 56];
  var HINGE = { h: [66.5, 40], n: [58, 44], p: HINGE_P, ...legs(HINGE_P) };
  var FRONT3 = {
    h: [50, 16],
    n: [50, 26],
    p: [50, 51],
    sN: [58, 27],
    sF: [42, 27],
    pN: [55, 51],
    pF: [45, 51],
    lN: [[57, 68], [58, 84.5], [61, 86]],
    lF: [[43, 68], [42, 84.5], [39, 86]]
  };
  var UNDER_FEET = ["wN", "cN", "cF", "wF"];
  var ARMS_FRONT2 = ["lF", "torso", "lN", "aF", "aN", "head"];
  var post = (x, top) => ({ t: "line", a: [x, 90], b: [x, top], w: 2.4 });
  var SEATED = { p: [34, 82], lN: leg([34, 82], [67, 83], -1, -70), lF: leg([34, 82], [68, 81.5], -1, -70) };
  var KNEEL = { h: [44, 34], n: [43, 43.5], p: [41, 68.5], lN: [[43, 85.5], [26, 86], [19, 86.5]], lF: [[58, 68], [59, FL - 1], [67, FL]] };
  var BANDS = {
    "band-squats": {
      band: ["wN", "cN"],
      frames: [
        { ...TALL, ...both2(arm([48, 26], [55, 28])) },
        { h: [53, 36], n: [48, 44.5], p: [33, 66], ...both2(arm([48, 44.5], [56, 46])), ...legs([33, 66]) }
      ]
    },
    "band-deadlift": {
      band: ["wN", "cN"],
      frames: [
        { ...HINGE, ...both2(arm([58, 44], [54, 67])) },
        { ...TALL, ...both2(arm([48, 26], [51, 49.5])) }
      ]
    },
    "band-good-mornings": {
      band: ["n", "cN"],
      frames: [
        { ...TALL, ...both2(arm([48, 26], [55, 30])) },
        { h: [75, 47], n: [65.5, 48.5], p: [41, 54], ...both2(arm([65.5, 48.5], [70, 54])), ...legs([41, 54]) }
      ]
    },
    "band-pull-throughs": {
      props: [post(6, 66)],
      band: [[6, 74], "wN"],
      frames: [
        { h: [69, 42], n: [60.5, 46.5], p: [40, 57], ...both2(arm([60.5, 46.5], [43, 62])), ...legs([40, 57], 50) },
        { h: [50.5, 16], n: [50, 26], p: [51, 51], ...both2(arm([50, 26], [54, 49])), ...legs([51, 51], 50) }
      ]
    },
    "band-glute-kickbacks": {
      props: [post(84, 62)],
      band: [[84, 80], "cN"],
      frames: [
        { h: [60, 19.5], n: [56.5, 28.5], p: [48, 52], ...both2(arm([56.5, 28.5], [78, 34])), lN: legA([48, 52], 78, 100, 20), lF: leg([48, 52], [52, FL - 1]) },
        { h: [64, 22], n: [59, 30], p: [48, 52], ...both2(arm([59, 30], [80, 36])), lN: legA([48, 52], 142, 152, 80), lF: leg([48, 52], [52, FL - 1]) }
      ]
    },
    "band-seated-rows": {
      band: ["tN", "wN"],
      frames: [
        { h: [43, 49], n: [39, 57.5], ...SEATED, ...both2(arm([39, 57.5], [61.5, 66])) },
        { h: [32, 47.5], n: [32.5, 57], ...SEATED, ...both2(arm([32.5, 57], [39, 69])) }
      ]
    },
    "band-lat-pulldown": {
      props: [post(88, 5)],
      band: [[88, 7], "wN"],
      frames: [
        { ...KNEEL, ...both2(armA([43, 43.5], -48, -42)) },
        { ...KNEEL, ...both2(arm([43, 43.5], [49, 48])) }
      ]
    },
    "band-chest-press": {
      props: [post(6, 24)],
      band: [[6, 33], "wN"],
      frames: [
        { h: [50, 17], n: [49, 27], p: [46, 51.5], ...both2(arm([49, 27], [53, 35])), lN: leg([46, 51.5], [59, FL - 1]), lF: leg([46, 51.5], [32, 83], 1, 30) },
        { h: [53, 17.5], n: [51.5, 27], p: [47, 51.5], ...both2(armA([51.5, 27], 4, 0)), lN: leg([47, 51.5], [59, FL - 1]), lF: leg([47, 51.5], [32, 83], 1, 30) }
      ]
    },
    "band-triceps-pushdown": {
      props: [post(80, 5)],
      band: [[80, 7], "wN"],
      frames: [
        { ...TALL, ...both2(armA([48, 26], 85, -30)) },
        { ...TALL, ...both2(armA([48, 26], 88, 78)) }
      ]
    },
    "band-biceps-curls": {
      band: ["wN", "cN"],
      frames: [
        { ...TALL, ...both2(armA([48, 26], 90, 78)) },
        { ...TALL, ...both2(armA([48, 26], 92, -55)) }
      ]
    },
    "band-overhead-press": {
      band: UNDER_FEET,
      frames: [
        { ...FRONT3, aN: [[69, 36], [64, 26]], aF: [[31, 36], [36, 26]], z: ARMS_FRONT2 },
        { ...FRONT3, aN: [[62, 15.7], [62, 4]], aF: [[38, 15.7], [38, 4]], z: ARMS_FRONT2 }
      ]
    },
    "band-lateral-raises": {
      band: UNDER_FEET,
      frames: [
        { ...FRONT3, aN: [[61.5, 38.8], [62, 50.5]], aF: [[38.5, 38.8], [38, 50.5]], z: ARMS_FRONT2 },
        { ...FRONT3, aN: [[69.8, 29], [81.5, 30]], aF: [[30.2, 29], [18.5, 30]], z: ARMS_FRONT2 }
      ]
    },
    // Front view: anchored high on one side, pulled down across the body to the other hip.
    "band-wood-chop": {
      props: [post(8, 4)],
      band: [[8, 8], "wF"],
      frames: [
        { ...FRONT3, h: [49, 16], aN: [[47.5, 25], [35.5, 20]], aF: [[32, 20], [33.5, 18]], z: ARMS_FRONT2 },
        { ...FRONT3, h: [53, 17.5], n: [52, 27], sN: [60, 29], sF: [44, 27], aN: [[69, 37], [69, 49]], aF: [[53, 36], [65, 48]], z: ARMS_FRONT2 }
      ]
    },
    "band-assisted-pull-ups": {
      floor: BAR_FLOOR,
      props: BAR_PROP,
      band: [[48, 18], "cN", [52, 18]],
      frames: [DEAD_HANG, CHIN_OVER]
    }
  };

  // ../../src/lib/exercise-figures/kettlebell.ts
  var both3 = (a) => ({ aN: a, aF: [[a[0][0] + 1.5, a[0][1] - 1], [a[1][0] + 1.5, a[1][1] - 1]] });
  var legs2 = (hip, x = 47) => ({ lN: leg(hip, [x, FL - 1]), lF: leg(hip, [x + 2, FL - 1]) });
  var TALL2 = { h: [48.5, 16], n: [48, 26], p: [47, 51], ...legs2([47, 51]) };
  var HIKE = { h: [67, 40.5], n: [58.5, 45], p: [37, 58], ...legs2([37, 58]) };
  var FRONT4 = {
    h: [50, 16],
    n: [50, 26],
    p: [50, 51],
    sN: [58, 27],
    sF: [42, 27],
    pN: [55, 51],
    pF: [45, 51],
    lN: [[57, 68], [58, 84.5], [61, 86]],
    lF: [[43, 68], [42, 84.5], [39, 86]]
  };
  var ARMS_FRONT3 = ["lF", "torso", "lN", "aF", "aN", "head"];
  var FREE_F = [[38.5, 39], [37.5, 50.5]];
  var KETTLEBELL = {
    "kettlebell-swing": {
      kettlebell: "two",
      frames: [
        { ...HIKE, ...both3(arm([58.5, 45], [41, 61])) },
        { ...TALL2, ...both3(armA([48, 26], 4, -2)) }
      ]
    },
    "kettlebell-deadlift": {
      kettlebell: "two",
      frames: [
        { h: [66, 44], n: [57.5, 48.5], p: [36, 61], bell: 90, ...both3(arm([57.5, 48.5], [55, 71.5])), ...legs2([36, 61]) },
        { ...TALL2, bell: 90, ...both3(arm([48, 26], [51, 49.5])) }
      ]
    },
    "kettlebell-goblet-squat": {
      kettlebell: "two",
      frames: [
        { ...TALL2, bell: 90, ...both3(arm([48, 26], [56, 33])) },
        { h: [49, 37], n: [45.5, 46], p: [35, 68.5], bell: 90, ...both3(arm([45.5, 46], [55, 52])), ...legs2([35, 68.5]) }
      ]
    },
    "kettlebell-split-squat": {
      kettlebell: "two",
      frames: [
        { h: [46.5, 17], n: [46, 27], p: [45, 52], bell: 90, ...both3(arm([46, 27], [54, 34])), lN: leg([45, 52], [58, FL - 1]), lF: leg([45, 52], [23, 79], 1, 70) },
        { h: [45.5, 32], n: [45, 42], p: [44, 67], bell: 90, ...both3(arm([45, 42], [53, 49])), lN: leg([44, 67], [58, FL - 1]), lF: legA([44, 67], 112, 198, 70) }
      ]
    },
    "kettlebell-single-leg-deadlift": {
      kettlebell: "N",
      frames: [
        { ...TALL2, bell: 90, aN: arm([48, 26], [51, 49.5]), aF: arm([48, 26], [47, 49]), lN: leg([47, 51], [48, FL - 1]), lF: legA([47, 51], 100, 118, 50) },
        { h: [78, 52], n: [69, 54.5], p: [45, 53], bell: 90, aN: armA([69, 54.5], 88, 88), aF: armA([69, 54.5], 130, 160), lN: leg([45, 53], [48, FL - 1]), lF: legA([45, 53], 184, 184, 100) }
      ]
    },
    "kettlebell-rows": {
      kettlebell: "N",
      frames: [
        { h: [65, 38], n: [56.5, 42.5], p: [35, 55], aN: arm([56.5, 42.5], [55, 66]), aF: arm([56.5, 42.5], [60, 63]), lN: leg([35, 55], [30, FL - 1]), lF: leg([35, 55], [55, FL - 1]), bell: 90 },
        { h: [65, 38], n: [56.5, 42.5], p: [35, 55], aN: arm([56.5, 42.5], [49, 52]), aF: arm([56.5, 42.5], [60, 63]), lN: leg([35, 55], [30, FL - 1]), lF: leg([35, 55], [55, FL - 1]), bell: 90 }
      ]
    },
    "kettlebell-press": {
      kettlebell: "N",
      frames: [
        { ...FRONT4, bell: 40, aN: [[64, 37.5], [58, 28]], aF: FREE_F, z: ARMS_FRONT3 },
        { ...FRONT4, bell: 60, aN: [[61.5, 15.5], [61, 4]], aF: FREE_F, z: ARMS_FRONT3 }
      ]
    },
    "kettlebell-clean": {
      kettlebell: "N",
      frames: [
        { ...HIKE, bell: 130, aN: arm([58.5, 45], [42, 62]), aF: armA([58.5, 45], 120, 150) },
        { ...TALL2, bell: 100, aN: arm([48, 26], [53, 45]), aF: armA([48, 26], 105, 100) },
        { ...TALL2, bell: 110, aN: arm([48, 26], [55, 28]), aF: armA([48, 26], 100, 85) }
      ]
    },
    "kettlebell-snatch": {
      kettlebell: "N",
      frames: [
        { ...HIKE, bell: 130, aN: arm([58.5, 45], [42, 62]), aF: armA([58.5, 45], 120, 150) },
        { ...TALL2, bell: 100, aN: armA([48, 26], 15, 130), aF: armA([48, 26], 100, 80) },
        { ...TALL2, bell: 115, aN: armA([48, 26], -84, -88), aF: armA([48, 26], 70, 40) }
      ]
    },
    "kettlebell-floor-press": {
      kettlebell: "N",
      frames: [
        { h: [76, 81.5], n: [66.5, 83.5], p: [41.5, 83.5], aN: [[55.5, 85], [56, 73]], aF: armA([66.5, 83.5], 175, 178), lN: leg([41.5, 83.5], [25, FL - 0.5], -1, 187), lF: leg([41.5, 83.5], [23, FL - 0.5], -1, 187), bell: 150, z: ["aF", "lF", "torso", "lN", "head", "aN"] },
        { h: [76, 81.5], n: [66.5, 83.5], p: [41.5, 83.5], aN: [[66, 71.5], [66, 59.5]], aF: armA([66.5, 83.5], 175, 178), lN: leg([41.5, 83.5], [25, FL - 0.5], -1, 187), lF: leg([41.5, 83.5], [23, FL - 0.5], -1, 187), bell: 150, z: ["aF", "lF", "torso", "lN", "head", "aN"] }
      ]
    },
    // Front view: the bell circles the head — in front of the face, past one ear,
    // behind, past the other.
    "kettlebell-halo": {
      kettlebell: "two",
      loop: "cycle",
      frames: [
        { ...FRONT4, bell: 90, aN: [[66, 36], [55, 31]], aF: [[34, 36], [45, 31]], z: ARMS_FRONT3 },
        { ...FRONT4, bell: 0, aN: [[70, 21], [64, 11]], aF: [[45, 17], [57, 12]], z: ARMS_FRONT3 },
        { ...FRONT4, bell: -90, aN: [[65, 17], [54, 12]], aF: [[35, 17], [46, 12]], z: ["lF", "torso", "lN", "aF", "aN", "head"] }
      ]
    },
    "kettlebell-windmill": {
      kettlebell: "N",
      frames: [
        { ...FRONT4, bell: 60, aN: [[61, 15.5], [61, 4]], aF: FREE_F, lN: [[60, 68], [64, 84.5], [67, 86]], lF: [[40, 68], [36, 84.5], [33, 86]], z: ARMS_FRONT3 },
        { h: [31, 45], n: [39, 49], p: [57, 54], sN: [42, 42], sF: [36, 56], pN: [62, 52], pF: [52, 57], bell: 60, aN: [[42.5, 30], [43, 18]], aF: [[35, 68], [36, 79.5]], lN: [[63, 68.5], [64, 84.5], [67, 86]], lF: [[44, 71], [36, 84.5], [33, 86]], z: ["lF", "torso", "lN", "aF", "aN", "head"] }
      ]
    },
    "kettlebell-sumo-squat": {
      kettlebell: "two",
      frames: [
        { ...FRONT4, bell: 90, aN: [[58, 39], [51.5, 49]], aF: [[42, 39], [48.5, 49]], lN: [[62, 67.5], [68, 84.5], [71, 86]], lF: [[38, 67.5], [32, 84.5], [29, 86]], z: ARMS_FRONT3 },
        { h: [50, 31], n: [50, 41], p: [50, 66], sN: [58, 42], sF: [42, 42], pN: [55, 66], pF: [45, 66], bell: 90, aN: [[58, 54], [51.5, 64]], aF: [[42, 54], [48.5, 64]], lN: [[71, 68], [68, 84.5], [71, 86]], lF: [[29, 68], [32, 84.5], [29, 86]], z: ARMS_FRONT3 }
      ]
    },
    "kettlebell-suitcase-carry": {
      kettlebell: "N",
      frames: [
        { h: [50, 16], n: [50, 26], p: [50, 51], bell: 90, aN: [[51.5, 38], [52.5, 50]], aF: [[45, 38], [43, 49.5]], lN: [[57, 67.5], [62, 84.5], [69.5, 82]], lF: [[45, 68], [35.5, 82.5], [41, FL]] },
        { h: [50, 16], n: [50, 26], p: [50, 51], bell: 90, aN: [[51.5, 38], [52.5, 50]], aF: [[53, 38], [56, 49.5]], lN: [[45, 68], [35.5, 82.5], [41, FL]], lF: [[57, 67.5], [62, 84.5], [69.5, 82]] }
      ],
      key: 0
    }
  };

  // ../../src/lib/exercise-figures/index.ts
  var EXERCISE_FIGURES = {
    ...LEGS,
    ...CORE,
    ...UPPER2,
    ...YOGA,
    ...TRX,
    ...BANDS,
    ...KETTLEBELL
  };

  // ../../../../../../tmp/claude-1000/-home-janah-dev-brocco/f1618570-c72b-4a23-9bc2-92872f581ffb/scratchpad/figs.ts
  window.FIGURES = EXERCISE_FIGURES;
})();
