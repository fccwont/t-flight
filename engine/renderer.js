// WebGL2 renderer: Blinn-Phong lighting, hemisphere ambient, PCF shadow map, fog, gamma correction,
// optional gradient sky, optional logarithmic depth (for huge view distances) and an overlay pass (gizmos).
(function () {
  const TE = window.TE;
  const { mat4, vec3 } = TE;

  const MAIN_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
uniform mat4 uModel;
uniform mat3 uNormalMat;
uniform mat4 uViewProj;
uniform mat4 uLightViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out vec4 vLightPos;
out float vDepthW;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = uNormalMat * aNormal;
  vColor = aColor;
  vLightPos = uLightViewProj * wp;
  gl_Position = uViewProj * wp;
  vDepthW = 1.0 + gl_Position.w;
}`;

  const MAIN_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in vec4 vLightPos;
in float vDepthW;
uniform float uLogDepth; // 1 / log2(far + 1), or 0 for normal depth
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uChecker;
uniform float uShininess;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAmbient;
uniform vec3 uCameraPos;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform sampler2DShadow uShadowMap;
out vec4 outColor;

float shadowFactor(vec3 n) {
  vec3 p = vLightPos.xyz / vLightPos.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = max(0.002 * (1.0 - dot(n, uLightDir)), 0.0004);
  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float s = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      s += texture(uShadowMap, vec3(p.xy + vec2(x, y) * texel, p.z - bias));
  return s / 9.0;
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 base = pow(uColor * vColor, vec3(2.2));
  if (uChecker > 0.0) {
    vec3 c = floor((vWorldPos - n * 0.01) * uChecker);
    base *= mix(0.75, 1.0, mod(c.x + c.y + c.z, 2.0));
  }
  float ndl = max(dot(n, uLightDir), 0.0);
  vec3 v = normalize(uCameraPos - vWorldPos);
  vec3 h = normalize(uLightDir + v);
  float spec = ndl > 0.0 ? pow(max(dot(n, h), 0.0), uShininess) * 0.3 : 0.0;
  float sh = shadowFactor(n);
  vec3 ambient = mix(uAmbient * 0.35, uAmbient, n.y * 0.5 + 0.5);
  vec3 col = base * (ambient + uLightColor * ndl * sh) + uLightColor * spec * sh + pow(uEmissive, vec3(2.2));
  float d = length(uCameraPos - vWorldPos);
  float fog = 1.0 - exp(-pow(d * uFogDensity, 2.0));
  col = mix(col, pow(uFogColor, vec3(2.2)), fog);
  outColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
  gl_FragDepth = uLogDepth > 0.0 ? log2(vDepthW) * uLogDepth : gl_FragCoord.z;
}`;

  // Fullscreen gradient sky with a sun disk, drawn behind everything.
  const SKY_VS = `#version 300 es
uniform mat4 uInvViewProj;
out vec3 vDir;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vec4 w = uInvViewProj * vec4(p, 1.0, 1.0);
  vDir = w.xyz / w.w;
  gl_Position = vec4(p, 0.9999, 1.0);
}`;

  const SKY_FS = `#version 300 es
precision highp float;
in vec3 vDir;
uniform vec3 uCameraPos;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
out vec4 outColor;
void main() {
  vec3 d = normalize(vDir - uCameraPos);
  float t = pow(clamp(d.y, 0.0, 1.0), 0.45);
  vec3 col = mix(uHorizon, uZenith, t);
  if (d.y < 0.0) col = uHorizon;
  float sd = max(dot(d, uLightDir), 0.0);
  col += uLightColor * (pow(sd, 900.0) * 3.0 + pow(sd, 12.0) * 0.18);
  outColor = vec4(col, 1.0);
}`;

  const SHADOW_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uModel;
uniform mat4 uLightViewProj;
void main() { gl_Position = uLightViewProj * uModel * vec4(aPos, 1.0); }`;

  const SHADOW_FS = `#version 300 es
precision mediump float;
void main() {}`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader error: ' + gl.getShaderInfoLog(s));
    return s;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Link error: ' + gl.getProgramInfoLog(program));
    // Lazily cached uniform locations (null for unknown/optimized-out names, which WebGL ignores).
    const u = new Proxy({}, { get: (cache, name) => (name in cache ? cache[name] : (cache[name] = gl.getUniformLocation(program, name))) });
    return { program, u };
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = (this.gl = canvas.getContext('webgl2', { antialias: true }));
      if (!gl) throw new Error('WebGL2 is not supported by this browser.');

      this.main = createProgram(gl, MAIN_VS, MAIN_FS);
      this.shadow = createProgram(gl, SHADOW_VS, SHADOW_FS);
      this.sky = createProgram(gl, SKY_VS, SKY_FS);
      this.skyVao = gl.createVertexArray();
      this.logDepth = false; // enable for view distances of many kilometers
      this.shadowSize = 2048;
      this.shadowRange = 35; // half-size of the area around the camera that receives shadows
      this._initShadowMap();

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.vertexAttrib3f(2, 1, 1, 1); // default vertex color (white) for meshes without colors
    }

    _initShadowMap() {
      const gl = this.gl;
      this.shadowTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.shadowFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    // geo: { positions, normals, indices, colors? } — plain arrays or typed arrays.
    createMesh(geo) {
      const gl = this.gl;
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const attrib = (loc, data) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      };
      attrib(0, geo.positions);
      attrib(1, geo.normals);
      if (geo.colors) attrib(2, geo.colors);
      const big = geo.positions.length / 3 > 65535;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, big ? new Uint32Array(geo.indices) : new Uint16Array(geo.indices), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: geo.indices.length, indexType: big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
    }

    _resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.floor(this.canvas.clientWidth * dpr);
      const h = Math.floor(this.canvas.clientHeight * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
    }

    _draw(mesh) {
      const gl = this.gl;
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    }

    render(scene, camera) {
      const gl = this.gl;
      this._resize();
      const visible = (e) => e.visible && (!e.parent || visible(e.parent));
      const all = scene.entities.filter((e) => e.mesh && visible(e));
      const drawables = all.filter((e) => !e.overlay);
      const overlays = all.filter((e) => e.overlay);
      const { light, fog } = scene;

      // Directional light frustum follows a point slightly ahead of the camera.
      const f = camera.forward();
      const center = [camera.position[0] + f[0] * 12, camera.position[1], camera.position[2] + f[2] * 12];
      const r = this.shadowRange;
      const lightView = mat4.lookAt(vec3.add(center, vec3.scale(light.direction, 80)), center, [0, 1, 0]);
      const lightViewProj = mat4.multiply(mat4.ortho(-r, r, -r, r, 1, 200), lightView);

      // --- Shadow pass ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.shadow.program);
      gl.uniformMatrix4fv(this.shadow.u.uLightViewProj, false, lightViewProj);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(2, 4);
      for (const e of drawables) {
        if (!e.castShadow) continue;
        gl.uniformMatrix4fv(this.shadow.u.uModel, false, e.matrix);
        this._draw(e.mesh);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // --- Main pass ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(fog.color[0], fog.color[1], fog.color[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = this.canvas.width / this.canvas.height;
      const viewProj = camera.viewProjection(aspect);
      if (scene.sky) {
        const s = this.sky.u;
        gl.useProgram(this.sky.program);
        gl.uniformMatrix4fv(s.uInvViewProj, false, mat4.invert(viewProj));
        gl.uniform3fv(s.uCameraPos, camera.position);
        gl.uniform3fv(s.uZenith, scene.sky.zenith);
        gl.uniform3fv(s.uHorizon, scene.sky.horizon || fog.color);
        gl.uniform3fv(s.uLightDir, light.direction);
        gl.uniform3fv(s.uLightColor, light.color);
        gl.depthMask(false);
        gl.bindVertexArray(this.skyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.depthMask(true);
      }

      const { u } = this.main;
      gl.useProgram(this.main.program);
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniform1f(u.uLogDepth, this.logDepth ? 1 / Math.log2(camera.far + 1) : 0);
      gl.uniformMatrix4fv(u.uLightViewProj, false, lightViewProj);
      gl.uniform3fv(u.uLightDir, light.direction);
      gl.uniform3fv(u.uLightColor, light.color);
      gl.uniform3fv(u.uAmbient, light.ambient);
      gl.uniform3fv(u.uCameraPos, camera.position);
      gl.uniform3fv(u.uFogColor, fog.color);
      gl.uniform1f(u.uFogDensity, fog.density);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(u.uShadowMap, 0);

      const drawMain = (list) => {
        for (const e of list) {
          const m = e.matrix;
          const mat = e.material;
          gl.uniformMatrix4fv(u.uModel, false, m);
          gl.uniformMatrix3fv(u.uNormalMat, false, mat4.normalMatrix(m));
          gl.uniform3fv(u.uColor, mat.color);
          gl.uniform3fv(u.uEmissive, mat.emissive);
          gl.uniform1f(u.uChecker, mat.checker);
          gl.uniform1f(u.uShininess, mat.shininess);
          this._draw(e.mesh);
        }
      };
      drawMain(drawables);
      if (overlays.length) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        drawMain(overlays);
      }
      gl.bindTexture(gl.TEXTURE_2D, null); // avoid a feedback loop in next frame's shadow pass
      gl.bindVertexArray(null);
    }
  }

  TE.Renderer = Renderer;
})();
