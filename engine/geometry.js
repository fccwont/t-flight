// Procedural meshes. Each returns { positions, normals, indices } with CCW front faces.
(function () {
  const TE = window.TE;

  TE.geometry = {
    // Unit cube centered on the origin.
    box() {
      const faces = [
        { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
        { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
        { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
        { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
        { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
        { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
      ];
      const positions = [], normals = [], indices = [];
      for (const { n, u, v } of faces) {
        const base = positions.length / 3;
        for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          for (let k = 0; k < 3; k++) positions.push(0.5 * (n[k] + su * u[k] + sv * v[k]));
          normals.push(...n);
        }
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      return { positions, normals, indices };
    },

    sphere(radius = 0.5, lat = 16, lon = 24) {
      const positions = [], normals = [], indices = [];
      for (let i = 0; i <= lat; i++) {
        const theta = (i * Math.PI) / lat;
        for (let j = 0; j <= lon; j++) {
          const phi = (j * 2 * Math.PI) / lon;
          const n = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
          normals.push(...n);
          positions.push(n[0] * radius, n[1] * radius, n[2] * radius);
        }
      }
      for (let i = 0; i < lat; i++) {
        for (let j = 0; j < lon; j++) {
          const a = i * (lon + 1) + j, b = a + lon + 1;
          indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
      return { positions, normals, indices };
    },

    // Cylinder along Y, centered on the origin, with caps.
    cylinder(radius = 0.5, height = 1, segments = 12) {
      const positions = [], normals = [], indices = [];
      const h = height / 2;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        positions.push(c * radius, -h, s * radius, c * radius, h, s * radius);
        normals.push(c, 0, s, c, 0, s);
      }
      for (let i = 0; i < segments; i++) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      }
      for (const [y, ny] of [[h, 1], [-h, -1]]) {
        const center = positions.length / 3;
        positions.push(0, y, 0);
        normals.push(0, ny, 0);
        for (let i = 0; i <= segments; i++) {
          const a = (i / segments) * Math.PI * 2;
          positions.push(Math.cos(a) * radius, y, Math.sin(a) * radius);
          normals.push(0, ny, 0);
        }
        for (let i = 0; i < segments; i++) {
          const r = center + 1 + i;
          if (ny > 0) indices.push(center, r + 1, r);
          else indices.push(center, r, r + 1);
        }
      }
      return { positions, normals, indices };
    },

    // Flat-shaded cone along Y (apex up), centered on the origin. Good for low-poly trees.
    cone(radius = 0.5, height = 1, segments = 8) {
      const positions = [], normals = [], indices = [];
      const h = height / 2;
      const ring = (i) => {
        const a = (i / segments) * Math.PI * 2;
        return [Math.cos(a) * radius, -h, Math.sin(a) * radius];
      };
      for (let i = 0; i < segments; i++) {
        const b0 = ring(i), b1 = ring(i + 1), apex = [0, h, 0];
        const n = TE.vec3.normalize(TE.vec3.cross(TE.vec3.sub(apex, b0), TE.vec3.sub(b1, b0)));
        const base = positions.length / 3;
        positions.push(...b0, ...apex, ...b1, ...b0, ...b1, 0, -h, 0);
        normals.push(...n, ...n, ...n, 0, -1, 0, 0, -1, 0, 0, -1, 0);
        indices.push(base, base + 1, base + 2, base + 5, base + 3, base + 4);
      }
      return { positions, normals, indices };
    },

    // Torus around the X axis (like a tire). R = ring radius, r = tube radius.
    torus(R = 0.4, r = 0.1, segments = 32, sides = 12) {
      const positions = [], normals = [], indices = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2, ey = Math.cos(a), ez = Math.sin(a);
        for (let j = 0; j <= sides; j++) {
          const p = (j / sides) * Math.PI * 2, cp = Math.cos(p), sp = Math.sin(p);
          const n = [sp, ey * cp, ez * cp];
          normals.push(...n);
          positions.push(r * n[0], R * ey + r * n[1], R * ez + r * n[2]);
        }
      }
      for (let i = 0; i < segments; i++) {
        for (let j = 0; j < sides; j++) {
          const a = i * (sides + 1) + j, b = a + sides + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
      return { positions, normals, indices };
    },

    // Sweep a circle of `radius` along a path of points (handlebars, springs, bent tubes).
    tube(path, radius = 0.05, sides = 8) {
      const { vec3 } = TE;
      const positions = [], normals = [], indices = [];
      let n = null;
      for (let i = 0; i < path.length; i++) {
        const t = vec3.normalize(vec3.sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
        if (!n) n = vec3.normalize(vec3.cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        n = vec3.normalize(vec3.sub(n, vec3.scale(t, vec3.dot(n, t)))); // parallel transport
        const b = vec3.cross(t, n);
        for (let j = 0; j <= sides; j++) {
          const p = (j / sides) * Math.PI * 2;
          const d = vec3.add(vec3.scale(n, Math.cos(p)), vec3.scale(b, Math.sin(p)));
          normals.push(...d);
          positions.push(...vec3.add(path[i], vec3.scale(d, radius)));
        }
      }
      for (let i = 0; i < path.length - 1; i++) {
        for (let j = 0; j < sides; j++) {
          const a = i * (sides + 1) + j, c = a + sides + 1;
          indices.push(a, a + 1, c, c, a + 1, c + 1);
        }
      }
      return { positions, normals, indices };
    },

    // Bake many transformed, colored copies of geometries into one mesh (one draw call).
    // parts: [{ geo, matrix, color }]
    merge(parts) {
      const positions = [], normals = [], colors = [], indices = [];
      for (const { geo, matrix, color = [1, 1, 1] } of parts) {
        const m = matrix || TE.mat4.identity();
        const nm = TE.mat4.normalMatrix(m);
        const base = positions.length / 3;
        const gp = geo.positions, gn = geo.normals;
        for (let i = 0; i < gp.length; i += 3) {
          const x = gp[i], y = gp[i + 1], z = gp[i + 2];
          positions.push(
            m[0] * x + m[4] * y + m[8] * z + m[12],
            m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14]
          );
          const nx = gn[i], ny = gn[i + 1], nz = gn[i + 2];
          const n = TE.vec3.normalize([
            nm[0] * nx + nm[3] * ny + nm[6] * nz,
            nm[1] * nx + nm[4] * ny + nm[7] * nz,
            nm[2] * nx + nm[5] * ny + nm[8] * nz,
          ]);
          normals.push(n[0], n[1], n[2]);
          if (geo.colors) colors.push(geo.colors[i] * color[0], geo.colors[i + 1] * color[1], geo.colors[i + 2] * color[2]);
          else colors.push(color[0], color[1], color[2]);
        }
        for (const idx of geo.indices) indices.push(idx + base);
      }
      return { positions, normals, colors, indices };
    },
  };
})();
