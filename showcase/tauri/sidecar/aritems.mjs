// The 3D things of the AR assistant (mobilelens.mjs): simple shapes with light, drawn over the camera picture on the phone, standing upright and turning with the
// iPhone's own sense of which way is down. The same thing can be handed to Apple's AR viewer as a USDZ file made here, which puts it on the real floor in its
// real size. No library, and nothing leaves the phone. createItems is sent as text, so it may use nothing from outside itself.
export function createItems(canvas) {
  var rad = Math.PI / 180, meshes = {};
  // ---- shapes, one unit big
  function lathe(prof, S) { // prof: [radius, height, normal out, normal up]
    var p = [], n = [], ix = [], C = prof.length; for (var j = 0; j <= S; j++) { var a = 2 * Math.PI * j / S, c = Math.cos(a), s = Math.sin(a); prof.forEach(function (q) { p.push(q[0] * c, q[1], q[0] * s); n.push(q[2] * c, q[3], q[2] * s); }); }
    for (j = 0; j < S; j++) for (var i = 0; i < C - 1; i++) { var k = j * C + i, m = k + C; ix.push(k, k + 1, m, m, k + 1, m + 1); } return { p: p, n: n, ix: ix };
  }
  function shape(part) {
    var s = part.size, w = Math.max(s[0], s[2]), r = part.shape === 'capsule' ? Math.min(1, w / s[1]) : part.shape === 'ring' ? Math.min(.49, s[1] / w) : 0, key = part.shape + r.toFixed(2); if (meshes[key]) return meshes[key]; var g, q = [], i, a;
    if (part.shape === 'box') { g = { p: [], n: [], ix: [] }; [[0, 1, 2], [1, 2, 0], [2, 0, 1]].forEach(function (x) { [1, -1].forEach(function (d) { var b = g.p.length / 3; [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) { var v = [0, 0, 0], m = [0, 0, 0]; v[x[0]] = d * .5; v[x[1]] = c[0] * .5 * d; v[x[2]] = c[1] * .5; m[x[0]] = d; g.p.push(v[0], v[1], v[2]); g.n.push(m[0], m[1], m[2]); }); g.ix.push(b, b + 1, b + 2, b, b + 2, b + 3); }); }); }
    else if (part.shape === 'ring') { g = { p: [], n: [], ix: [] }; var R = .5 - r / 2, S = 40, K = 14; for (i = 0; i <= S; i++) for (a = 0; a <= K; a++) { var u = 2 * Math.PI * i / S, v = 2 * Math.PI * a / K, e = R + r / 2 * Math.cos(v); g.p.push(e * Math.cos(u), .5 * Math.sin(v), e * Math.sin(u)); g.n.push(Math.cos(v) * Math.cos(u), Math.sin(v) * r, Math.cos(v) * Math.sin(u)); if (i < S && a < K) { var k = i * (K + 1) + a, m = k + K + 1; g.ix.push(k, k + 1, m, m, k + 1, m + 1); } } }
    else {
      if (part.shape === 'cylinder') q = [[0, -.5, 0, -1], [.5, -.5, 0, -1], [.5, -.5, 1, 0], [.5, .5, 1, 0], [.5, .5, 0, 1], [0, .5, 0, 1]]; else if (part.shape === 'cone') q = [[0, -.5, 0, -1], [.5, -.5, 0, -1], [.5, -.5, .9, .45], [0, .5, .9, .45]];
      else if (part.shape === 'dome') { q = [[0, -.5, 0, -1], [.5, -.5, 0, -1]]; for (i = 0; i <= 10; i++) { a = i / 10 * Math.PI / 2; q.push([.5 * Math.cos(a), -.5 + Math.sin(a), Math.cos(a), Math.sin(a) * .5]); } }
      else if (part.shape === 'capsule') { var c = r / 2; for (i = 0; i <= 16; i++) { a = -Math.PI / 2 + i / 16 * Math.PI; q.push([.5 * Math.cos(a), Math.sin(a) * c + (i < 8.5 ? -1 : 1) * (.5 - c), Math.cos(a), Math.sin(a) * r]); if (i === 8) q.push([.5, .5 - c, 1, 0]); } }
      else for (i = 0; i <= 18; i++) { a = -Math.PI / 2 + i / 18 * Math.PI; q.push([.5 * Math.cos(a), .5 * Math.sin(a), Math.cos(a), Math.sin(a)]); }
      g = lathe(q, 28);
    }
    return meshes[key] = g;
  }
  // ---- 3 by 3 turns, row by row
  function mul(a, b) { var o = []; for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[j + 3] + a[i * 3 + 2] * b[j + 6]); return o; }
  function app(m, v) { return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]; }
  function flip(m) { return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]; }
  function rx(a) { var c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; } function ry(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; } function rz(a) { var c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
  var turned = function (t) { return mul(rz(t[2] * rad), mul(ry(t[1] * rad), rx(t[0] * rad))); };
  // ---- which way is down: from the iPhone's sensors, or as if he looked down a little
  var sense = null; function feel(e, angle) { if (e.beta == null || e.gamma == null) return; var R = mul(mul(rz((e.alpha || 0) * rad), rx(e.beta * rad)), mul(ry(e.gamma * rad), rz(-(angle || 0) * rad))); sense = flip([R[0], R[1], R[2], R[6], R[7], R[8], -R[3], -R[4], -R[5]]); }
  var view = function (roll) { return sense || mul(rz(-(roll || 0)), rx(22 * rad)); };
  // ---- drawing
  var gl = null, P = null, bufs = {}, items = [], next = 1;
  function start() {
    if (gl) return true; gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true }); if (!gl) return false;
    var sh = function (t, s) { var x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }; P = gl.createProgram();
    gl.attachShader(P, sh(gl.VERTEX_SHADER, 'attribute vec3 p,n;uniform mat3 M,W;uniform vec3 T;uniform vec4 F;varying vec3 N,V;void main(){vec3 q=M*p+T;N=normalize(W*n);V=q;gl_Position=vec4(q.x*F.x,q.y*F.y,-q.z*1.0002-F.z,-q.z);}'));
    gl.attachShader(P, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 N,V;uniform vec4 C;uniform vec3 L;uniform float G,S;void main(){if(S>.5){float r=length(V.xy);gl_FragColor=vec4(0.);return;}vec3 n=normalize(N),e=normalize(-V);if(dot(n,e)<0.)n=-n;float d=max(dot(n,L),0.),k=.5+.5*dot(n,normalize(L+vec3(0.,1.,0.)));vec3 h=normalize(L+e);float s=pow(max(dot(n,h),0.),42.)*.35,f=pow(1.-max(dot(n,e),0.),3.)*.22;vec3 c=C.rgb*(.34+.32*k+.62*d)+s+f*(C.rgb*.5+.5);c=mix(c,C.rgb*1.15+.18*max(dot(n,e),0.),G);float a=min(1.,C.a+(s+f)*(1.-C.a));gl_FragColor=vec4(min(c,1.)*a,a);}'));
    gl.linkProgram(P); if (!gl.getProgramParameter(P, gl.LINK_STATUS)) { gl = null; return false; }
    var Z = gl.createProgram(); gl.attachShader(Z, sh(gl.VERTEX_SHADER, 'attribute vec3 p;uniform mat3 M;uniform vec3 T;uniform vec4 F;varying vec2 U;void main(){U=p.xz*2.;vec3 q=M*p+T;gl_Position=vec4(q.x*F.x,q.y*F.y,-q.z*1.0002-F.z,-q.z);}')); gl.attachShader(Z, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 U;void main(){float r=length(U);gl_FragColor=vec4(0.,0.,0.,.42*pow(max(0.,1.-r),1.6));}')); gl.linkProgram(Z);
    var loc = function (p, l) { l.forEach(function (n) { p[n] = gl.getUniformLocation(p, n); }); }; loc(P, ['M', 'W', 'T', 'F', 'C', 'L', 'G']); loc(Z, ['M', 'T', 'F']); P.p = gl.getAttribLocation(P, 'p'); P.n = gl.getAttribLocation(P, 'n'); Z.p = gl.getAttribLocation(Z, 'p'); P.Z = Z; gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); return true;
  }
  function buffer(g) { if (g.b) return g.b; var mk = function (t, a) { var b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, a, gl.STATIC_DRAW); return b; }; return g.b = { p: mk(gl.ARRAY_BUFFER, new Float32Array(g.p)), n: mk(gl.ARRAY_BUFFER, new Float32Array(g.n)), ix: mk(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.ix)), c: g.ix.length }; }
  var rgb = function (c) { return [1, 3, 5].map(function (i) { return parseInt(c.slice(i, i + 2), 16) / 255; }); };
  /** An item: thing = what the Mac made (arlens.mjs readItem). px: how big its biggest side looks. */
  function add(thing, px) { var i = { id: next++, thing: thing, x: 0, y: 0, px: px || 160, yaw: -.5, roll: 0, born: Date.now(), shown: true }; items.push(i); return i; }
  function remove(i) { items = items.filter(function (x) { return x !== i; }); }
  /** One picture. focal: how long the lens is, in points on the screen. → the labels, where they are now */
  function draw(W, H, focal, t) {
    var out = []; if (!items.length) { if (gl) gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); return out; } if (!start()) return out;
    var d = Math.min(2, window.devicePixelRatio || 1), w = Math.round(W * d), h = Math.round(H * d); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var F = [2 * focal / W, 2 * focal / H, .2, 0], D = 8;
    items.forEach(function (it) {
      if (!it.shown) return; var age = Math.min(1, (Date.now() - it.born) / 450), grow = 1 - Math.pow(1 - age, 3), k = it.px / focal * D * grow, T = [(it.x - W / 2) / focal * D, -(it.y - H / 2) / focal * D, -D], V = mul(view(it.roll), ry(it.yaw)), L = app(view(it.roll), [.35, .8, .5]), l = Math.hypot(L[0], L[1], L[2]); L = L.map(function (v) { return v / l; }); if (sense == null) L = [.3, .78, .55];
      var foot = 0; it.thing.parts.forEach(function (p) { if (p.at[1] < .5) foot = Math.max(foot, Math.hypot(p.at[0], p.at[2]) + Math.max(p.size[0], p.size[2]) / 2); }); foot = Math.min(1.1, foot * 2.5) * k;
      var Z = P.Z; gl.useProgram(Z); gl.depthMask(false); var sq = buffer(meshes.floor = meshes.floor || { p: [-.5, 0, -.5, .5, 0, -.5, .5, 0, .5, -.5, 0, .5], n: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], ix: [0, 1, 2, 0, 2, 3] }); gl.bindBuffer(gl.ARRAY_BUFFER, sq.p); gl.enableVertexAttribArray(Z.p); gl.vertexAttribPointer(Z.p, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sq.ix); gl.uniformMatrix3fv(Z.M, false, new Float32Array(flip(V.map(function (v) { return v * foot; })))); gl.uniform3fv(Z.T, T); gl.uniform4fv(Z.F, F); gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0); gl.depthMask(true);
      gl.useProgram(P); gl.uniform4fv(P.F, F); gl.uniform3fv(P.L, L); gl.enableVertexAttribArray(P.p); gl.enableVertexAttribArray(P.n);
      var list = it.thing.parts.map(function (p) { var at = p.orbit ? app(ry(p.orbit * rad * t), p.at) : p.at, R = mul(V, mul(ry((p.spin || 0) * rad * t), turned(p.turn))), b = 1 + (p.beat ? p.beat * Math.pow(Math.max(0, Math.sin(t * 7)), 2) : 0), c = app(V, at); return { p: p, R: R, s: p.size.map(function (v) { return Math.max(1e-4, v * k * b); }), T: [T[0] + c[0] * k, T[1] + c[1] * k, T[2] + c[2] * k] }; });
      list.sort(function (a, b) { return (a.p.clear > 0 ? 1 : 0) - (b.p.clear > 0 ? 1 : 0) || (a.p.clear > 0 ? a.T[2] - b.T[2] : 0); });
      list.forEach(function (q) {
        var g = buffer(shape(q.p)), R = q.R, s = q.s, c = rgb(q.p.color); gl.bindBuffer(gl.ARRAY_BUFFER, g.p); gl.vertexAttribPointer(P.p, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, g.n); gl.vertexAttribPointer(P.n, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ix);
        gl.uniformMatrix3fv(P.M, false, new Float32Array([R[0] * s[0], R[3] * s[0], R[6] * s[0], R[1] * s[1], R[4] * s[1], R[7] * s[1], R[2] * s[2], R[5] * s[2], R[8] * s[2]])); gl.uniformMatrix3fv(P.W, false, new Float32Array([R[0] / s[0], R[3] / s[0], R[6] / s[0], R[1] / s[1], R[4] / s[1], R[7] / s[1], R[2] / s[2], R[5] / s[2], R[8] / s[2]].map(function (v) { return v * k * .01; })));
        gl.uniform3fv(P.T, q.T); gl.uniform4fv(P.C, c.concat(1 - q.p.clear)); gl.uniform1f(P.G, q.p.glow ? 1 : 0); gl.depthMask(!(q.p.clear > 0)); gl.drawElements(gl.TRIANGLES, g.c, gl.UNSIGNED_SHORT, 0);
        if (q.p.label) out.push({ it: it, part: q.p, x: W / 2 + q.T[0] / -q.T[2] * focal, y: H / 2 - q.T[1] / -q.T[2] * focal, z: q.T[2] });
      }); gl.depthMask(true);
      var mid = app(V, [0, .5 * Math.max.apply(null, it.thing.parts.map(function (p) { return p.at[1] + p.size[1] / 2; })), 0]); it.cx = it.x + mid[0] * it.px; it.cy = it.y - mid[1] * it.px;
    });
    return out;
  }
  /** The thing under his finger. */
  function pick(x, y) { var best = null, d = 1e9; items.forEach(function (i) { if (!i.shown) return; var q = Math.hypot(x - (i.cx == null ? i.x : i.cx), y - (i.cy == null ? i.y : i.cy)); if (q < Math.max(36, i.px * .6) && q < d) { d = q; best = i; } }); return best; }
  /** Where a place on the screen lies in the room (a direction), and back. Only with the sensors. */
  function toRoom(x, y, W, H, f) { return sense ? app(flip(sense), [(x - W / 2) / f, -(y - H / 2) / f, -1]) : null; }
  function fromRoom(v, W, H, f) { if (!sense || !v) return null; var c = app(sense, v); return c[2] > -.05 ? { x: c[0] > 0 ? W * 3 : -W * 2, y: H / 2 } : { x: W / 2 + c[0] / -c[2] * f, y: H / 2 - c[1] / -c[2] * f }; }

  // ---- for Apple's AR viewer: one USDZ file (a zip without squeezing, each file starting at a multiple of 64)
  function usda(thing) {
    var f = function (v) { return (Math.round(v * 1e5) / 1e5).toString(); }, m = Math.max(.005, thing.cm / 100), s = '#usda 1.0\n(\n    defaultPrim = "Root"\n    metersPerUnit = 1\n    upAxis = "Y"\n)\n\ndef Xform "Root" (\n    kind = "component"\n)\n{\n', mats = {}, tail = '';
    thing.parts.forEach(function (p, i) {
      var g = shape(p), R = turned(p.turn), q = [], n = [], k; for (k = 0; k < g.p.length; k += 3) { var v = app(R, [g.p[k] * p.size[0], g.p[k + 1] * p.size[1], g.p[k + 2] * p.size[2]]), u = app(R, [g.n[k] / p.size[0], g.n[k + 1] / p.size[1], g.n[k + 2] / p.size[2]]), l = Math.hypot(u[0], u[1], u[2]) || 1; q.push('(' + v.map(function (x, a) { return f((x + p.at[a]) * m); }).join(', ') + ')'); n.push('(' + u.map(function (x) { return f(x / l); }).join(', ') + ')'); }
      var key = p.color.slice(1) + (p.glow ? 'g' : '') + Math.round(p.clear * 10); if (!mats[key]) { mats[key] = 1; var c = rgb(p.color).map(function (x) { return f(x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4)); }).join(', '); tail += '    def Material "M' + key + '"\n    {\n        token outputs:surface.connect = </Root/M' + key + '/S.outputs:surface>\n        def Shader "S"\n        {\n            uniform token info:id = "UsdPreviewSurface"\n            color3f inputs:diffuseColor = (' + c + ')\n' + (p.glow ? '            color3f inputs:emissiveColor = (' + c + ')\n' : '') + '            float inputs:roughness = 0.55\n            float inputs:metallic = 0\n            float inputs:opacity = ' + f(1 - p.clear) + '\n            token outputs:surface\n        }\n    }\n'; }
      s += '    def Mesh "P' + i + '" (\n        prepend apiSchemas = ["MaterialBindingAPI"]\n    )\n    {\n        uniform bool doubleSided = 1\n        int[] faceVertexCounts = [' + Array(g.ix.length / 3).fill(3).join(', ') + ']\n        int[] faceVertexIndices = [' + g.ix.join(', ') + ']\n        normal3f[] normals = [' + n.join(', ') + '] (\n            interpolation = "vertex"\n        )\n        point3f[] points = [' + q.join(', ') + ']\n        uniform token subdivisionScheme = "none"\n        rel material:binding = </Root/M' + key + '>\n    }\n';
    });
    return s + tail + '}\n';
  }
  function usdz(thing) {
    var enc = new TextEncoder(), body = enc.encode(usda(thing)), name = enc.encode('thing.usda'), c = 0xFFFFFFFF; for (var i = 0; i < body.length; i++) { c ^= body[i]; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; } c = (c ^ 0xFFFFFFFF) >>> 0;
    var head = 30 + name.length, pad = (64 - (head + 4) % 64) % 64 + 4, at = head + pad, all = new Uint8Array(at + body.length + 46 + name.length + 22), d = new DataView(all.buffer), o = 0, w2 = function (v) { d.setUint16(o, v, true); o += 2; }, w4 = function (v) { d.setUint32(o, v, true); o += 4; };
    w4(0x04034b50); w2(20); w2(0); w2(0); w2(0); w2(0x5c21); w4(c); w4(body.length); w4(body.length); w2(name.length); w2(pad); all.set(name, o); o += name.length; w2(0x1986); w2(pad - 4); o = at; all.set(body, o); o += body.length; var dir = o;
    w4(0x02014b50); w2(20); w2(20); w2(0); w2(0); w2(0); w2(0x5c21); w4(c); w4(body.length); w4(body.length); w2(name.length); w2(0); w2(0); w2(0); w2(0); w4(0); w4(0); all.set(name, o); o += name.length; var size = o - dir; w4(0x06054b50); w2(0); w2(0); w2(1); w2(1); w4(size); w4(dir); w2(0); return all;
  }
  return { available: function () { return start() && !gl.isContextLost(); }, up: function () { return app(view(0), [0, 1, 0]); }, add: add, remove: remove, draw: draw, pick: pick, feel: feel, toRoom: toRoom, fromRoom: fromRoom, usdz: usdz, usda: usda, get list() { return items; }, get senses() { return !!sense; }, clear: function () { items = []; } };
}
