"use strict";

const PI = Math.PI;
const DEG = PI / 180;
const WIDTH = 1440;
const HEIGHT = 720;
const SEGMENTS = 720;
const RINGS = 360;
const EARTH_RADIUS_M = 6_371_000;
const TILT = -23.44 * DEG;
const FOV_TAN = Math.tan(16 * DEG);
const DEFAULT_PITCH = 20 * DEG;
const DEFAULT_DISTANCE = 4.65;
const DEFAULT_AZIMUTH = -50;
const DEFAULT_RELIEF = 55;
const $ = (id) => document.getElementById(id);
const canvas = $("globe");
const locationButtons = [...document.querySelectorAll("[data-place]")];
const locations = {
  asia: { longitude: 91, pitch: 20 },
  america: { longitude: -78, pitch: 8 },
  ocean: { longitude: -153, pitch: 0 },
};
const state = {};

// UV is measured from 180°W and the North Pole. The DEM holds cell centers.
// Wrap longitude, clamp at the poles, and preserve signed meters on both sides of 0 m.
const heightSampling = `
  uniform highp isampler2D uDem;
  const float PI = 3.141592653589793;
  const float TAU = 2.0 * PI;
  const ivec2 gridSize = ivec2(1440, 720);
  int wrapColumn(int x) { return (x + gridSize.x) % gridSize.x; }
  float heightAt(vec2 uv) {
    vec2 pixel = uv * vec2(gridSize) - 0.5;
    ivec2 lower = ivec2(floor(pixel));
    int x0 = wrapColumn(lower.x);
    int x1 = wrapColumn(lower.x + 1);
    int y0 = clamp(lower.y, 0, gridSize.y - 1);
    int y1 = clamp(lower.y + 1, 0, gridSize.y - 1);
    vec2 fraction = fract(pixel);
    float north = mix(float(texelFetch(uDem, ivec2(x0, y0), 0).r), float(texelFetch(uDem, ivec2(x1, y0), 0).r), fraction.x);
    float south = mix(float(texelFetch(uDem, ivec2(x0, y1), 0).r), float(texelFetch(uDem, ivec2(x1, y1), 0).r), fraction.x);
    return mix(north, south, fraction.y);
  }
`;

const vertexSource = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location = 0) in vec2 aUV;
  uniform mat3 uModelViewRotation;
  uniform vec2 uPerspective;
  uniform float uDistance;
  uniform float uRelief;
  out vec2 vUV;
  out vec3 vNormal;
  out vec3 vRadial;
  out vec3 vPosition;
  ${heightSampling}

  void main() {
    float lat = PI * (0.5 - aUV.y);
    float lon = (aUV.x - 0.5) * TAU;
    float slat = sin(lat), clat = cos(lat), slon = sin(lon), clon = cos(lon);
    vec3 radial = vec3(clat * slon, slat, clat * clon);
    vec3 east = vec3(clon, 0.0, -slon);
    vec3 north = vec3(-slat * slon, clat, -slat * clon);
    float exaggeration = uRelief / 6371000.0;
    float meters = heightAt(aUV);
    // Give all longitudes the same height at each pole and blend one ring into it.
    float poleWeight = 1.0 - smoothstep(0.0, 1.0 / 360.0, min(aUV.y, 1.0 - aUV.y));
    meters = mix(meters, heightAt(vec2(0.5, aUV.y)), poleWeight);
    float radius = 1.0 + meters * exaggeration;
    const float stepAngle = PI / 360.0;
    const vec2 stepUV = vec2(1.0 / 720.0, 1.0 / 360.0);
    float dEast = heightAt(aUV + vec2(stepUV.x, 0.0)) - heightAt(aUV - vec2(stepUV.x, 0.0));
    float dNorth = heightAt(aUV - vec2(0.0, stepUV.y)) - heightAt(aUV + vec2(0.0, stepUV.y));
    vec3 normal = normalize(radial * radius - exaggeration * (1.0 - poleWeight) *
      (east * dEast / max(0.035, clat) + north * dNorth) / (2.0 * stepAngle));
    vRadial = uModelViewRotation * radial;
    vNormal = uModelViewRotation * normal;
    vPosition = vRadial * radius;
    vPosition.z -= uDistance;
    vUV = aUV;
    // Right-handed perspective with near=0.1 and far=30.
    gl_Position = vec4(vPosition.xy * uPerspective, -1.006689 * vPosition.z - 0.200669, -vPosition.z);
  }
`;

const fragmentSource = `#version 300 es
  precision highp float;
  precision highp int;
  uniform vec3 uSun;
  in vec2 vUV;
  in vec3 vNormal;
  in vec3 vRadial;
  in vec3 vPosition;
  out vec4 outColor;
  ${heightSampling}

  vec3 elevationColor(float h) {
    if (h < 0.0) {
      if (h > -600.0) return mix(vec3(.112,.353,.502), vec3(.306,.626,.716), smoothstep(-600.0,0.0,h));
      if (h > -4400.0) return mix(vec3(.065,.181,.331),vec3(.112,.353,.502),smoothstep(-4400.0,-600.0,h));
      return mix(vec3(.026,.048,.126),vec3(.065,.181,.331),smoothstep(-10000.0,-4400.0,h));
    }
    if (h < 550.0) return mix(vec3(.286,.493,.336),vec3(.474,.570,.329),smoothstep(0.0,550.0,h));
    if (h < 2000.0) return mix(vec3(.474,.570,.329),vec3(.684,.529,.342),smoothstep(550.0,2000.0,h));
    if (h < 4300.0) return mix(vec3(.684,.529,.342),vec3(.784,.637,.484),smoothstep(2000.0,4300.0,h));
    return mix(vec3(.784,.637,.484),vec3(.959,.953,.882),smoothstep(4300.0,7100.0,h));
  }

  void main() {
    float elevation = heightAt(vUV);
    vec3 base = elevationColor(elevation);
    vec3 normal = normalize(vNormal);
    vec3 radial = normalize(vRadial);
    vec3 eye = normalize(-vPosition);
    float terminator = dot(radial, uSun);
    float day = smoothstep(-.16, .12, terminator);
    float diffuse = max(dot(normal, uSun), 0.0);
    vec3 halfway = normalize(uSun + eye);
    float specular = pow(max(dot(normal, halfway), 0.0), 37.0);
    vec3 local = base * (.145 + day * (.28 + .70 * diffuse));
    local += day * specular * (elevation < 0.0 ? vec3(.063,.096,.125) : vec3(.024));
    float rim = pow(1.0 - clamp(dot(radial, eye), 0.0, 1.0), 3.2);
    local += rim * vec3(.097,.229,.401) * (.25 + .75 * day);
    outColor = vec4(local, 1.0);
  }
`;

function multiply(a, b) {
  return [0, 1, 2].flatMap((col) => [0, 1, 2].map((row) =>
    a[row] * b[col * 3] + a[row + 3] * b[col * 3 + 1] + a[row + 6] * b[col * 3 + 2]));
}
function rotateX(a) {
  const s = Math.sin(a), c = Math.cos(a);
  return [1, 0, 0, 0, c, s, 0, -s, c];
}
function rotateY(a) {
  const s = Math.sin(a), c = Math.cos(a);
  return [c, 0, -s, 0, 1, 0, s, 0, c];
}
function rotateZ(a) {
  const s = Math.sin(a), c = Math.cos(a);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}
function transpose(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}
function transform(m, [x, y, z]) {
  return [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];
}
function clamp(x, low, high) { return Math.min(high, Math.max(low, x)); }

function selectPlace(place) {
  const target = locations[place];
  state.spin = -target.longitude * DEG;
  state.pitch = target.pitch * DEG;
  state.yaw = 0;
  for (const button of locationButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.place === place));
  }
  $("point").textContent = "지점을 클릭해 보세요";
}

function setRotation(running) {
  state.rotation = running;
  $("rotation").setAttribute("aria-pressed", String(running));
  $("rotation-text").textContent = running ? "자전 일시정지" : "자전 재생";
  $("rotation-icon").textContent = running ? "Ⅱ" : "▶";
  $("motion-label").classList.toggle("paused", !running);
  $("motion-label").innerHTML = running ? "<i></i> 자전 중" : "<i></i> 자전 정지";
}

function updateReadouts() {
  $("relief-value").textContent = `${$("relief").value}×`;
  $("azimuth-value").textContent = `${$("azimuth").value.replace("-", "−")}°`;
}

function reset() {
  selectPlace("asia");
  state.pitch = DEFAULT_PITCH;
  state.distance = DEFAULT_DISTANCE;
  state.lightTime = 0;
  $("relief").value = DEFAULT_RELIEF;
  $("azimuth").value = DEFAULT_AZIMUTH;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  $("animate-light").checked = !reducedMotion;
  setRotation(!reducedMotion);
  updateReadouts();
}

async function loadElevation() {
  if (typeof DecompressionStream !== "function") throw new Error("This browser cannot decode gzip.");
  const compressed = Uint8Array.from(atob($("dem").textContent.trim()), (c) => c.charCodeAt(0));
  const byteStream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  const decoded = await new Response(byteStream).arrayBuffer();
  if (decoded.byteLength !== WIDTH * HEIGHT * 2) throw new Error("Unexpected DEM byte count.");
  const raw = new DataView(decoded);
  const meters = new Int16Array(WIDTH * HEIGHT);
  for (let i = 0; i < meters.length; i++) meters[i] = raw.getInt16(i * 2, true);
  return meters;
}

function makeProgram(gl) {
  const shaders = [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]].map(([type, code]) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  });
  const program = gl.createProgram();
  for (const shader of shaders) gl.attachShader(program, shader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  for (const shader of shaders) gl.deleteShader(shader);
  return program;
}

function makeMesh(gl) {
  const stride = SEGMENTS + 1;
  const uv = new Float32Array(stride * (RINGS + 1) * 2);
  const triangles = new Uint32Array(6 * SEGMENTS * (RINGS - 1));
  let vi = 0, ti = 0;
  for (let y = 0; y <= RINGS; y++) {
    for (let x = 0; x <= SEGMENTS; x++) {
      uv[vi++] = x / SEGMENTS;
      uv[vi++] = y / RINGS;
      if (y === RINGS || x === SEGMENTS) continue;
      const a = y * stride + x;
      const b = a + 1, c = a + stride, d = c + 1;
      if (y > 0) {
        triangles[ti++] = a; triangles[ti++] = c; triangles[ti++] = b;
      }
      if (y < RINGS - 1) {
        triangles[ti++] = b; triangles[ti++] = c; triangles[ti++] = d;
      }
    }
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
  return triangles.length;
}

function uploadDem(gl, meters) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16I, WIDTH, HEIGHT, 0, gl.RED_INTEGER, gl.SHORT, meters);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
}

function sampleElevation(meters, longitude, latitude) {
  const col = (longitude + 180) / 360 * WIDTH - 0.5;
  const row = (90 - latitude) / 180 * HEIGHT - 0.5;
  const x = Math.floor(col), y = Math.floor(row);
  const u = col - x, v = row - y;
  const at = (c, r) => meters[clamp(r, 0, HEIGHT - 1) * WIDTH + (c + WIDTH) % WIDTH];
  const north = at(x, y) * (1 - u) + at(x + 1, y) * u;
  const south = at(x, y + 1) * (1 - u) + at(x + 1, y + 1) * u;
  return north * (1 - v) + south * v;
}

function identifyPoint(event, meters) {
  if (!state.lastRotation) return;
  const bounds = canvas.getBoundingClientRect();
  const px = (2 * (event.clientX - bounds.left) / bounds.width - 1) * state.lastTanX;
  const py = (1 - 2 * (event.clientY - bounds.top) / bounds.height) * state.lastTanY;
  // Intersect a view-space ray with the reference sphere to locate the sampled cell.
  const a = 1 + px * px + py * py;
  const distance = state.lastDistance;
  const discriminant = distance * distance - a * (distance * distance - 1);
  if (discriminant < 0) {
    $("point").textContent = "지구 표면을 클릭해 보세요";
    return;
  }
  const t = (distance - Math.sqrt(discriminant)) / a;
  const [x, y, z] = transform(transpose(state.lastRotation), [px * t, py * t, distance - t]);
  const latitude = Math.asin(clamp(y, -1, 1)) / DEG;
  const longitude = Math.atan2(x, z) / DEG;
  const h = Math.round(sampleElevation(meters, longitude, latitude));
  const ns = latitude >= 0 ? "N" : "S", ew = longitude >= 0 ? "E" : "W";
  const elevation = h.toLocaleString("ko-KR", {signDisplay: "exceptZero"});
  $("point").textContent = `${Math.abs(latitude).toFixed(2)}°${ns} · ${Math.abs(longitude).toFixed(2)}°${ew} · ${elevation} m`;
}

function bindControls(meters) {
  $("rotation").addEventListener("click", () => setRotation(!state.rotation));
  $("reset").addEventListener("click", reset);
  for (const key of ["relief", "azimuth"]) $(key).addEventListener("input", updateReadouts);
  for (const button of locationButtons) button.addEventListener("click", () => selectPlace(button.dataset.place));

  let pointer;
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || pointer) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!pointer.moved && Math.hypot(dx, dy) < 3) return;
    pointer.moved = true;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    state.yaw = (state.yaw + dx * 0.007) % (2 * PI);
    state.pitch = clamp(state.pitch - dy * 0.007, -1.4, 1.4);
    for (const button of locationButtons) button.setAttribute("aria-pressed", "false");
    canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointerup", (event) => {
    if (pointer?.id === event.pointerId && !pointer.moved) identifyPoint(event, meters);
  });
  canvas.addEventListener("lostpointercapture", () => {
    pointer = undefined;
    canvas.classList.remove("dragging");
  });
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    state.distance = clamp(state.distance * Math.exp(event.deltaY * 0.001), 2.55, 9);
  }, { passive: false });
  return () => Boolean(pointer);
}

async function start() {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!gl) throw new Error("WebGL 2 is unavailable.");
  const meters = await loadElevation();
  const program = makeProgram(gl);
  gl.useProgram(program);
  const u = Object.fromEntries(["uDem", "uModelViewRotation", "uPerspective", "uDistance", "uRelief", "uSun"].map((name) =>
    [name, gl.getUniformLocation(program, name)]));
  const indexCount = makeMesh(gl);
  uploadDem(gl, meters);
  gl.uniform1i(u.uDem, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  const dragging = bindControls(meters);
  reset();
  let frame, lastTime, lastValues;
  function render(time) {
    const dt = lastTime === undefined ? 0 : clamp((time - lastTime) / 1000, 0, 0.08);
    lastTime = time;
    if (state.rotation && !dragging()) state.spin = (state.spin + 2 * PI * dt / 48) % (2 * PI);
    if ($("animate-light").checked) state.lightTime += dt;
    const pixelRatio = Math.min(devicePixelRatio, 1.6);
    const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
    const values = [width, height, state.distance, state.pitch, state.yaw, state.spin,
      state.lightTime, Number($("relief").value), Number($("azimuth").value)];
    if (!lastValues || values.some((value, i) => value !== lastValues[i])) {
      draw(...values);
      lastValues = values;
    }
    frame = requestAnimationFrame(render);
  }

  function draw(width, height, distance, pitch, yaw, spin, lightTime, relief, azimuth) {
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const camera = rotateX(pitch);
    // Child vertices spin about local Y first, then inherit the parent's axial tilt.
    const model = multiply(rotateY(yaw), multiply(rotateZ(TILT), rotateY(spin)));
    const modelView = multiply(camera, model);
    const elevation = (19 + 12 * Math.sin(lightTime * .12)) * DEG;
    const az = (azimuth + 18 * Math.sin(lightTime * .18)) * DEG;
    const sun = transform(camera, [Math.cos(elevation) * Math.sin(az), Math.sin(elevation), Math.cos(elevation) * Math.cos(az)]);
    const aspect = width / height;
    const tanY = FOV_TAN / Math.min(1, aspect);
    const tanX = tanY * aspect;
    gl.uniformMatrix3fv(u.uModelViewRotation, false, modelView);
    gl.uniform2f(u.uPerspective, 1 / tanX, 1 / tanY);
    gl.uniform1f(u.uDistance, distance);
    gl.uniform1f(u.uRelief, relief);
    gl.uniform3fv(u.uSun, sun);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);
    Object.assign(state, { lastRotation: modelView, lastTanX: tanX, lastTanY: tanY, lastDistance: distance });
  }
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    $("status").hidden = false;
    $("status").textContent = "그래픽 연결이 끊겼습니다. 페이지를 새로고침해 주세요.";
  });
  frame = requestAnimationFrame(render);
  $("status").hidden = true;
}

start().catch((error) => {
  console.error(error);
  $("status").textContent = "3D 모델을 열 수 없습니다. WebGL 2를 지원하는 최신 Chrome, Edge 또는 Safari에서 다시 열어 주세요.";
});
