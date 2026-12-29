uniform float bronze;
uniform float night;
void main() {
    vec3 normal0 = normalize(surface);
    vec3 eye = normalize(cameraPosition-world);
    float black = tier==1. ? night : 0.;
    vec2 coord = bedding(world);
    vec4 cut = texture2D(stone,coord);
    vec4 fine = texture2D(stone,coord*1.97);
    float grit = random(floor(gl_FragCoord.xy))-.5;
    vec2 height = vec2(texture2D(stone,coord+vec2(.00074,0.)).b,texture2D(stone,coord+vec2(0.,.00074)).b)-cut.bb;
    vec3 slope = vec3(height.x-.29*height.y,1.23*height.y,height.y+.29*height.x);
    vec3 N = normalize(normal0-(slope-normal0*dot(slope,normal0))*(bronze>.5 ? .033 : .7));
    vec3 R = reflect(-eye,N);
    float sun = visibility(normal0);
    float NdotL = max(.0,dot(N,lightDir));
    float sky = max(.0,.52+.48*N.y);
    vec2 at = atlas(local.xz,tier);
    vec4 map = texture2D(channels,clamp(at,vec2(.001,tier/3.+.001),vec2(.999,(tier+1.)/3.-.001)));
    float bank = (abs(local.x)<5.8 && (tier==0. || local.z>-.5)) ? map.r : 4.;
    float ambient = .39 + .61*smoothstep(-.39,.48,local.y);
    // Occlusion from the next riser and the warm penumbra at its foot.
    float rise = local.y<.09 ? 0. : local.y<.22 ? .282 : .626;
    float contact = step(local.y,.28)*exp(-abs(bank-rise)*14.);
    ambient *= 1.-.57*contact;
    float wet = (1.-smoothstep(-.06,.095,local.y))*step(bank,.044)*smoothstep(.04,.63,texture2D(state,at).r);
    float stains = cut.r-.5 + (fine.r-.5)*.34;
    float grain = (cut.a-.5)*.15 + (fine.a-.5)*.14 + grit*.043;
    float pits = clamp(cut.g*1.23+fine.g*.68,0.,.97);
    vec3 beige = vec3(.87,.7,.502) + stains*vec3(.61,.69,.76) + grain;
    beige *= 1.-.77*pits;
    beige *= 1.-.42*wet;
    // Reuse the mineral and inclusion layers of the quarry sample. The
    // honed cut exposes fine crystals with much shallower relief than tufa.
    float mineral = .58*cut.b+.42*fine.b;
    float crystal = smoothstep(.624,.735,mineral)+.45*cut.g;
    vec3 basalt = vec3(.032,.032,.034)*(1.+.43*stains+1.7*grain+.13*grit+1.45*crystal);
    vec3 albedo = mix(beige,basalt,black);
    // Large off-axis light flag above the right corner, as in a studio.
    float flag = smoothstep(2.99,5.16,world.x-.39*world.z+.26*sin(world.x*1.3)+stains*.5);
    sun *= 1.-.84*flag*(1.-black);
    vec3 bounce = mix(vec3(.353,.255,.167),vec3(.5,.535,.59),sky);
    vec3 direct = vec3(1.,.935,.816)*4.1;
    direct = mix(direct,vec3(1.,1.,1.04)*1.23,black);
    bounce = mix(bounce,vec3(.51,.51,.53)*(.67+.33*sky),black);
    vec3 color = albedo*(bounce*ambient + direct*NdotL*sun);
    color += wet*vec3(.26,.2,.12)*sheen(R,vec3(-.27,.41,-1.),37.,.001);
    color += .19*sun*sheen(R,lightDir,11.,.003)*(1.-.92*black);
    float polish = sheen(R,vec3(-.82,.29,-.76),21.,.002);
    color += (.003+ .075*polish)*(black*.35+.09)*ambient;
    // Honed edge flashes on the radius, kept off the matte flat.
    color += vec3(.95,.91,.83)*(.039+.47*(1.-black))*sky*(1.-abs(normal0.y))*sun*NdotL;
    if (black>0. && bronze<.5) {
        float up = max(0.,normal0.y);
        float bevel = 4.*up*(1.-up);
        float aperture = smoothstep(-.15,.41,local.y);
        float occlusion = 1.-.48*contact-.27*(1.-aperture);
        vec3 polishN = normalize(mix(normal0,N,.29));
        vec3 polishR = reflect(-eye,polishN);
        float silk = sheen(polishR,vec3(-.91,.57,-.46),26.,.004);
        float cutLight = (.032+.081*max(.0,dot(normal0.xz,vec2(.8,.6))))*bevel;
        color *= mix(1.,occlusion,black);
        color += black*(.052*silk*up*(.25+.75*sun)+cutLight)
               *(.29+.71*aperture)*(.78+.35*mineral+.47*crystal);
        if (abs(bank)<.08) {
            // Sample inside the wet cell. Pigment rises in the porous wall,
            // leaving a narrow, curved specular return at the contact line.
            vec4 liquid = texture2D(state,at+normal0.xz*cell*1.6/domain);
            float level = -.013+.126*(liquid.r-1.)+.037*stains+.012*(mineral-.5);
            float h = local.y-level;
            float film = black*smoothstep(.25,.78,liquid.a)*smoothstep(.1,.64,liquid.r)
                       * (1.-smoothstep(.021,.068,h))*exp(-12.*abs(bank));
            float ridge = exp(-48.*abs(h-.017));
            float roughness = .078;
            vec3 wetN = normalize(polishN+vec3(0.,ridge*1.52,0.));
            vec3 wetR = reflect(-eye,wetN);
            float glint = sheen(wetR,vec3(-.72,.41,-.63),4./(roughness*roughness),.002);
            float rim = ridge*smoothstep(.04,.67,dot(wetR.xz,vec2(.81,.59)));
            vec3 stain = vec3(.132,.004,.006)*(.15+.85*ridge);
            color = mix(color,color*.49+stain+glint*.28+rim*.028,film);
        }
    }
    if (bronze>.5) {
        float brush = random(vec2(floor(local.x*72.),floor(local.z*680.)));
        vec3 metal = mix(vec3(.463,.204,.077),vec3(.083,.082,.085),black);
        float refl = .16 + 1.19*sheen(R,vec3(.48,.59,-1.),8.,0.) + .61*max(0.,R.y);
        color = metal*(refl*(.8+brush*.33)*(.26+.74*sun)+.49*NdotL*sun);
        color *= .9+.2*sin(local.z*5.-local.x*3.);
        color += vec3(1.1,.85,.57)*sheen(R,vec3(.76,.37,-.35),54.,.006);
        color += vec3(.96,.78,.5)*max(0.,N.y*(1.-N.y))*7.;
    }
    if (tier==2.) color *= 1.-.996*night;
    if (tier==3.) color = mix(color*.235,vec3(.005),night);
    if (tier==1.) color *= mix(.52,1.,night);
    gl_FragColor = vec4(color,1.);
    #include <tonemapping_fragment>
    gl_FragColor.rgb = mix(vec3(dot(gl_FragColor.rgb,vec3(.23,.66,.11))),gl_FragColor.rgb,1.17);
    #include <colorspace_fragment>
}
