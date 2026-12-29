// Bake a seamless slab sample once. Channels are vein colour, pits,
// surface height and inclusions. Normals are derived after mip filtering.
varying vec2 vUv;
float hash(vec2 p) {
    vec3 v = fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
    v += dot(v,v.yzx+19.19);
    return fract((v.x+v.y)*v.z);
}
float rock(vec2 uv, vec2 size) {
    vec2 p = uv*size;
    vec2 i = floor(p), f = fract(p);
    f *= f*(3.-2.*f);
    vec2 a = mod(i,size), b = mod(i+1.,size);
    return mix(mix(hash(a),hash(vec2(b.x,a.y)),f.x),
               mix(hash(vec2(a.x,b.y)),hash(b),f.x),f.y);
}
void main() {
    vec2 p = vUv;
    float drift = rock(p,vec2(3.,4.))*.027 + rock(p,vec2(9.,14.))*.006 + rock(p,vec2(41.,38.))*.002;
    p.y += drift;
    float base = .38*rock(p,vec2(6.,9.)) + .36*rock(p,vec2(8.,32.))
               + .16*rock(p,vec2(15.,128.)) + .1*rock(p,vec2(67.,391.));
    float grain = hash(floor(gl_FragCoord.xy));
    float fleck = rock(p,vec2(580.,720.));
    float strand = rock(p,vec2(24.,229.));
    float dust = rock(p,vec2(125.,481.));
    float bed = smoothstep(.34,.74,rock(p,vec2(7.,51.))*.65+strand*.35);
    float pores = rock(p,vec2(290.,504.))*.48 + rock(p,vec2(135.,227.))*.31 + fleck*.21;
    float holes = smoothstep(.683,.88,pores + .12*bed + dust*.069-.113 + grain*.071);
    float dots = smoothstep(.81,.97,grain*.31 + fleck*.69);
    float pits = max(holes,dots);
    float layer = base*.76 + .18*strand + .06*dust;
    gl_FragColor = vec4(layer,pits,.43+.09*dust+.14*fleck+.11*grain-.45*pits,grain);
}
