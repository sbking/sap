uniform sampler2D stone;
uniform sampler2D sunMap;
uniform mat4 sunMatrix;
uniform vec3 lightDir;
uniform float tier;
varying vec3 local;
varying vec3 world;
varying vec3 surface;
varying vec2 st;

float random(vec2 c) {
    vec3 p = fract(vec3(c.xyx)*.1031);
    p += dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
}

// The orthographic depth map is static between changes to the gates.
// A rotated disk gives the extended sunlight a short contact penumbra.
float visibility(vec3 n) {
    vec3 proj = (sunMatrix*vec4(world+n*.014,1.)).xyz*.5+.5;
    if (max(abs(proj.x-.5),abs(proj.y-.5))>.497) return 1.;
    float angle = random(floor(gl_FragCoord.xy))*6.283185;
    vec2 dir = vec2(cos(angle),sin(angle));
    float lit = 0.;
    for (int i=0; i<12; ++i) {
        dir = mat2(-.73737,.67549,-.67549,-.73737)*dir;
        float d = texture2D(sunMap,proj.xy+dir*.00065*sqrt(float(i)+.5)).r;
        lit += step(proj.z-.00062,d);
    }
    return lit*(1./12.);
}

float sheen(vec3 R, vec3 direction, float narrow, float variance) {
    float dotV = max(dot(R,normalize(direction)),.0);
    float k = 1.+variance*narrow;
    return exp2((dotV-1.)*narrow/k)/sqrt(k);
}

vec2 bedding(vec3 p) {
    return vec2(p.x+.29*p.z, p.z-.29*p.x+p.y*1.23)*.122;
}
