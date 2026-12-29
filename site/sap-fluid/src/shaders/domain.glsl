uniform sampler2D channels;
uniform sampler2D state;
uniform vec4 valves[3]; // atlas position in metres, field angle, size
uniform float clock;
uniform float cell;
const vec2 domain = vec2(12.,36.);

vec2 atlas(vec2 local, float level) {
    float end = level == 0. ? 3.5 : level == 1. ? 8.2 : 9.;
    return (local + vec2(6., (level+1.)*12.-end))/domain;
}

// Signed distance to the same tapered triangle used for the moving valve.
float wedge(vec2 p, vec4 gate) {
    float a = gate.z, c = cos(a), s = sin(a);
    vec2 v = mat2(c,s,-s,c)*(p-gate.xy);
    v.x = abs(v.x);
    v.y += 1.18*gate.w;
    vec2 side = vec2(.82,1.86)*gate.w;
    vec2 u = v-side*clamp(dot(v,side)/dot(side,side),0.,1.);
    vec2 b = v-vec2(min(v.x,side.x),side.y);
    float inside = max(v.x*side.y-v.y*side.x, v.y-side.y);
    return sign(inside)*sqrt(min(dot(u,u),dot(b,b)));
}

float wallAt(vec2 at, float distanceToBank) {
    vec2 p = at*domain;
    return max(distanceToBank, -min(wedge(p,valves[0]),min(wedge(p,valves[1]),wedge(p,valves[2]))));
}
