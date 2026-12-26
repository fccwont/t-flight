// Minimal vector / matrix math. Matrices are column-major Float32Array(16), like WebGL expects.
(function () {
  const TE = window.TE || (window.TE = {});

  TE.vec3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    length: (a) => Math.hypot(a[0], a[1], a[2]),
    normalize(a) {
      const l = Math.hypot(a[0], a[1], a[2]);
      return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
    },
    distance: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  };

  // Quaternions are [x, y, z, w].
  const quat = (TE.quat = {
    identity: () => [0, 0, 0, 1],
    fromAxisAngle(axis, angle) {
      const a = TE.vec3.normalize(axis), s = Math.sin(angle / 2);
      return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)];
    },
    multiply(a, b) {
      return [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
      ];
    },
    conjugate: (q) => [-q[0], -q[1], -q[2], q[3]],
    normalize(q) {
      const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
      return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
    },
    // Rotate vector v by unit quaternion q.
    rotate(q, v) {
      const [x, y, z, w] = q;
      const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
      return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
    },
    // Integrate angular velocity w (body frame, rad/s) over dt.
    integrateBody(q, w, dt) {
      const d = [w[0] * dt * 0.5, w[1] * dt * 0.5, w[2] * dt * 0.5, 0];
      const dq = quat.multiply(q, d);
      return quat.normalize([q[0] + dq[0], q[1] + dq[1], q[2] + dq[2], q[3] + dq[3]]);
    },
  });

  const mat4 = (TE.mat4 = {
    identity() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },

    multiply(a, b) {
      const out = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          out[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return out;
    },

    perspective(fovy, aspect, near, far) {
      const out = new Float32Array(16);
      const f = 1 / Math.tan(fovy / 2);
      out[0] = f / aspect;
      out[5] = f;
      out[10] = (far + near) / (near - far);
      out[11] = -1;
      out[14] = (2 * far * near) / (near - far);
      return out;
    },

    ortho(l, r, b, t, n, f) {
      const out = new Float32Array(16);
      out[0] = 2 / (r - l);
      out[5] = 2 / (t - b);
      out[10] = -2 / (f - n);
      out[12] = -(r + l) / (r - l);
      out[13] = -(t + b) / (t - b);
      out[14] = -(f + n) / (f - n);
      out[15] = 1;
      return out;
    },

    lookAt(eye, target, up) {
      const v = TE.vec3;
      const z = v.normalize(v.sub(eye, target));
      const x = v.normalize(v.cross(up, z));
      const y = v.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -v.dot(x, eye), -v.dot(y, eye), -v.dot(z, eye), 1,
      ]);
    },

    // Translation * RotationZYX (euler radians) * Scale
    fromTRS(t, r, s) {
      const cx = Math.cos(r[0]), sx = Math.sin(r[0]);
      const cy = Math.cos(r[1]), sy = Math.sin(r[1]);
      const cz = Math.cos(r[2]), sz = Math.sin(r[2]);
      const out = new Float32Array(16);
      out[0] = cy * cz * s[0];
      out[1] = cy * sz * s[0];
      out[2] = -sy * s[0];
      out[4] = (sx * sy * cz - cx * sz) * s[1];
      out[5] = (sx * sy * sz + cx * cz) * s[1];
      out[6] = sx * cy * s[1];
      out[8] = (cx * sy * cz + sx * sz) * s[2];
      out[9] = (cx * sy * sz - sx * cz) * s[2];
      out[10] = cx * cy * s[2];
      out[12] = t[0];
      out[13] = t[1];
      out[14] = t[2];
      out[15] = 1;
      return out;
    },

    // Translation * Rotation(quaternion) * Scale
    fromQTS(t, q, s) {
      const [x, y, z, w] = q;
      const out = new Float32Array(16);
      out[0] = (1 - 2 * (y * y + z * z)) * s[0];
      out[1] = 2 * (x * y + z * w) * s[0];
      out[2] = 2 * (x * z - y * w) * s[0];
      out[4] = 2 * (x * y - z * w) * s[1];
      out[5] = (1 - 2 * (x * x + z * z)) * s[1];
      out[6] = 2 * (y * z + x * w) * s[1];
      out[8] = 2 * (x * z + y * w) * s[2];
      out[9] = 2 * (y * z - x * w) * s[2];
      out[10] = (1 - 2 * (x * x + y * y)) * s[2];
      out[12] = t[0];
      out[13] = t[1];
      out[14] = t[2];
      out[15] = 1;
      return out;
    },

    invert(a) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
      const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
      const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
      const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
      const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
      const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
      const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
      const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
      const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      if (!det) return mat4.identity();
      det = 1 / det;
      return new Float32Array([
        (a11 * b11 - a12 * b10 + a13 * b09) * det,
        (a02 * b10 - a01 * b11 - a03 * b09) * det,
        (a31 * b05 - a32 * b04 + a33 * b03) * det,
        (a22 * b04 - a21 * b05 - a23 * b03) * det,
        (a12 * b08 - a10 * b11 - a13 * b07) * det,
        (a00 * b11 - a02 * b08 + a03 * b07) * det,
        (a32 * b02 - a30 * b05 - a33 * b01) * det,
        (a20 * b05 - a22 * b02 + a23 * b01) * det,
        (a10 * b10 - a11 * b08 + a13 * b06) * det,
        (a01 * b08 - a00 * b10 - a03 * b06) * det,
        (a30 * b04 - a31 * b02 + a33 * b00) * det,
        (a21 * b02 - a20 * b04 - a23 * b00) * det,
        (a11 * b07 - a10 * b09 - a12 * b06) * det,
        (a00 * b09 - a01 * b07 + a02 * b06) * det,
        (a31 * b01 - a30 * b03 - a32 * b00) * det,
        (a20 * b03 - a21 * b01 + a22 * b00) * det,
      ]);
    },

    // Euler rotation (for fromTRS) that turns the +Y axis to point along `dir`.
    alignY(dir) {
      const d = TE.vec3.normalize(dir);
      return [Math.asin(Math.max(-1, Math.min(1, d[2]))), 0, Math.atan2(-d[0], d[1])];
    },

    // Matrix that stretches a unit Y-axis shape (height 1, radius 0.5) from point a to point b.
    // width/depth are the diameters across the segment.
    segment(a, b, width, depth = width) {
      const d = TE.vec3.sub(b, a);
      const mid = TE.vec3.scale(TE.vec3.add(a, b), 0.5);
      return mat4.fromTRS(mid, mat4.alignY(d), [width, TE.vec3.length(d), depth]);
    },

    // Inverse-transpose of the upper 3x3, so normals stay correct under non-uniform scale.
    normalMatrix(m) {
      const i = mat4.invert(m);
      return new Float32Array([i[0], i[4], i[8], i[1], i[5], i[9], i[2], i[6], i[10]]);
    },
  });
})();
