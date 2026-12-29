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

// Height, radial slope and crest of a jet's impact ring. Evaluate
// the same profile on the mesh and at the finer spacing of the reflections.
vec3 impactRing(vec2 delta, vec3 jet) {
    float r = length(delta);
    float a = atan(delta.y,delta.x+.00001);
    float t = clock*4.7+jet.x*12.;
    float lobe = sin(5.*a+t)+.52*sin(8.*a-.73*t);
    float rim = r-(.097+.2*jet.z+.017*lobe);
    float crown = exp(-rim*rim*410.);
    float height = crown*(.048+.042*lobe+.031*lobe*lobe);
    float phase = 42.*rim-t*1.84+.48*sin(3.*a+t);
    float wake = smoothstep(.01,.1,rim)*exp(-4.6*abs(rim));
    float slope = -345.*rim*height+.33*wake*cos(phase);
    return vec3(height+.017*wake*sin(phase),slope,crown*(1.+.41*lobe));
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
