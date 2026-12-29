uniform float cascade;
uniform float night;
uniform vec3 mouth[6];
varying vec2 flowUv;
varying vec2 shape;

float bubble(vec2 p) {
    vec2 id = floor(p);
    vec2 q = fract(p)-.25-.5*vec2(random(id),random(id+8.));
    float size = .037+.124*pow(random(id+14.),3.);
    float f = length(q)/size;
    float shell = smoothstep(.37,.82,f)*(1.-smoothstep(.82,1.4,f));
    return shell*(.67+.88*dot(q/size,vec2(-.73,-.66)))*smoothstep(.41,.67,random(id-5.));
}
float foam(vec2 coords, vec2 velocity, float time) {
    vec2 p = coords - velocity*fract(time)*.22;
    return bubble(p*3.9)+.67*bubble(p*9.1);
}
void main() {
    vec4 map = texture2D(channels,flowUv);
    vec4 water = texture2D(state,flowUv);
    float dist = wallAt(flowUv,map.r);
    bool fall = cascade>.5;
    if ((!fall && dist>.003) || water.r<.11) discard;
    float phase = smoothstep(.32,.67,water.a);
    vec3 V = normalize(cameraPosition-world);
    vec2 pixel = cell/domain;
    vec2 ex = vec2(pixel.x,0.), ey = vec2(0.,pixel.y);
    vec2 grad = vec2(
        wallAt(flowUv+ex,texture2D(channels,flowUv+ex).r)-wallAt(flowUv-ex,texture2D(channels,flowUv-ex).r),
        wallAt(flowUv+ey,texture2D(channels,flowUv+ey).r)-wallAt(flowUv-ey,texture2D(channels,flowUv-ey).r)
    )/(2.*cell);
    vec2 wave = vec2(
        texture2D(state,flowUv+ex).r-texture2D(state,flowUv-ex).r,
        texture2D(state,flowUv+ey).r-texture2D(state,flowUv-ey).r);
    float meniscus = exp(17.*min(0.,dist));
    float rim = exp(7.*min(0.,dist));
    float bend = fall ? smoothstep(.0,.18,shape.x) : 0.;
    vec2 p = local.xz + vec2(0.,shape.x);
    if (fall) p.x += .18*sin(6.283185*st.x)*bend;
    vec2 flow = fall ? vec2(0.,1.) : water.gb*.32;
    vec2 wind = p-vec2(.11,.42)*clock;
    float timeX = .42*clock;
    vec2 ripple = .11*sin(vec2(3.3,4.6)*wind.yx+sin(3.7*p.xy-timeX))
                + .058*sin(p.xy*9.3+wind.yx*3.7+sin(wind.yx*4.))
                + .025*sin(17.*wind.xy+2.*sin(3.*wind.yx));
    vec2 slope = grad*(meniscus*.97-.131*rim)+wave*.24+ripple*.4;
    // Broad eddies refract the stone independently of the small capillary ripples.
    vec2 eddy = vec2(texture2D(stone,wind*.088).r,texture2D(stone,.069*wind.yx).r)-.5;
    slope += eddy*.095;
    float impact = 0.;
    if (!fall && tier>0. && local.z<1.4) {
        for (int i=0;i<6;i++) {
            vec2 delta = local.xz-mouth[i].xy;
            float radius = length(delta);
            float contact = exp(-radius*4.3);
            slope += delta/(radius+.003)*contact*(.58+.83*sin(radius*31.-clock*6.5+3.*sin(delta.x*23.+clock*4.)));
            impact += contact;
        }
    }
    vec3 N = normalize(vec3(-slope.x,1.,-slope.y));
    if (fall) {
        N = normalize(mix(N,surface+vec3(ripple.x,ripple.y,ripple.x)*.82,bend));
        rim = mix(rim,1.-max(0.,dot(N,V)),bend);
    }
    vec3 R = reflect(-V,N);
    float fresnel = .036+.964*pow(1.-clamp(dot(N,V),.0,1.),5.);
    vec3 gx=dFdx(N),gy=dFdy(N);
    float variance = min(.032,.21*(dot(gx,gx)+dot(gy,gy)));
    float roughness = mix(.05,.04,phase);
    float gloss = 4./(roughness*roughness);
    // Key, overhead silk and two long narrow reflected window frames.
    float key = sheen(R,lightDir,gloss,variance);
    float panel = sheen(R,vec3(.84,.24,-.81),160.,variance);
    float strip = exp2(-abs(R.y-.19+.15*R.z)*63.)*smoothstep(-.45,.0,R.x);
    strip += exp2(-abs(R.x+.14*R.z+.13*R.y)*82.)*smoothstep(.01,.47,R.y);
    float arc = max(.0,1.-abs(R.y-.22-R.x*.19)*19.);
    float window = smoothstep(.15,.75,arc)*smoothstep(-.12,.22,R.x);
    float fill = sheen(R,vec3(-.17,.86,-.78),49.,variance)*.047;
    float sky = (panel*.63+fill)*smoothstep(.0,.3,R.y);
    float sun = visibility(fall ? vec3(0.,1.,0.) : N);
    float glare = ((strip*1.87+window*.96)/(1.+variance*90.)+key*14.)*(.63+.37*sun);
    float optics = (sky+glare+.063*fresnel);
    if (fall) {
        float side = exp2(-abs(R.x+.21*R.y-.41*R.z)*26.);
        side += .42*exp2(-abs(R.x-.26*R.y+.77*R.z)*12.);
        optics = mix(optics,(side*.91+.023*fresnel)/(1.+9.*variance),smoothstep(.0,.44,shape.x));
    }
    vec2 uv = bedding(world+refract(-V,N,.67)*.38);
    vec4 base = texture2D(stone,uv);
    float grit = random(floor(gl_FragCoord.xy))-.5;
    float light = mix(.33,1.,sun)*(1.-.37*rim);
    float transmission = (1.-smoothstep(-.07,.04,dist))*(.56+.44*water.r);
    float lengthInSap = (.46+.27*transmission + .65*rim + .49*fresnel)/(max(.54,dot(N,V))+.24);
    if (fall) lengthInSap = mix(lengthInSap,.74+1.27*rim+.32*sin(13.*st.x+shape.x*.32)+.22*sin(31.*st.x+clock*.3),bend);
    // Beer–Lambert attenuation of the refracted quarry sample, with a
    // concentrated gold caustic at the return of the convex meniscus.
    vec3 bed = vec3(1.99,1.21,.66)*(.38+1.22*base.r-.96*base.g+.41*(base.a-.5));
    vec3 honey = bed*exp(-vec3(.93,2.36,8.3)*lengthInSap);
    float caustic = exp(-abs(rim-.41-.16*ripple.y)*17.)+.13*exp(-18.*abs(eddy.x+.1*ripple.y));
    honey *= light*(1.+ripple.x*.64+grit*.087+eddy.x*.73);
    honey += vec3(.74,.38,.022)*caustic*light;
    float time = clock*.38;
    float beads = mix(foam(p,flow,time),foam(p,flow,time+.5),abs(2.*fract(time)-1.));
    honey += vec3(1.6,1.0,.48)*max(0.,beads)+vec3(1.,.37,.04)*min(0.,beads);
    // Hemoglobin is opaque. None of the underlying limestone is transmitted.
    float edge = clamp(.02+.65*rim+.16*sun+1.27*ripple.x+grit*.041+.19*impact,.0,1.);
    vec3 crimson = mix(vec3(.112,.0001,.0015),vec3(1.,.005,.01),edge*edge);
    crimson *= .57+.57*light;
    vec3 color = mix(honey,crimson,phase);
    color += vec3(1.,.995,.975)*optics;
    if (tier>0. && !fall && local.z<-.04) {
        float basin = 10.;
        for(int i=0;i<6;i++) basin=min(basin,length(local.xz-mouth[i].xy)-mouth[i].z-.15);
        if (basin>.004) discard;
    }
    if (tier==2.) color *= 1.-.999*night;
    gl_FragColor = vec4(max(color,vec3(.0)),1.);
    #include <tonemapping_fragment>
    vec3 rgb = gl_FragColor.rgb;
    // Restore density after the AgX shoulder, leaving the white glints neutral.
    float white = smoothstep(.04,.8,optics);
    vec3 density = mix(vec3(1.045,.923,.083),vec3(.92,.014,.049),phase);
    rgb *= mix(density,vec3(1.),white);
    rgb.g = mix(rgb.g,rgb.g*.86,phase);
    rgb.b += .001*phase;
    gl_FragColor.rgb = rgb;
    #include <colorspace_fragment>
}
