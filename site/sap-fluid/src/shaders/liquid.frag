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

// A narrow strip light seen in reflection. Filter its footprint, conserving
// energy as a glint narrows below a pixel at the side of a stream.
float filament(float offset, float width) {
    float blur = .4*fwidth(offset);
    float radius = sqrt(width*width+blur*blur);
    return width/radius * exp(-offset*offset/(radius*radius));
}

// Compact, differentiable swells on a triangular lattice. Return the
// elevation and both analytic derivatives so magnification stays smooth.
vec3 swell(vec2 p) {
    vec2 i = floor(p+dot(p,vec2(.3660254)));
    vec2 a = p-i+dot(i,vec2(.2113249));
    vec2 j = a.x>a.y ? vec2(1.,0.) : vec2(0.,1.);
    vec2 b = a-j+.2113249, c = a-.5773503;
    vec3 angle = 6.2831853*vec3(random(i),random(i+j),random(i+1.));
    vec3 x = cos(angle), y = sin(angle);
    vec3 u = vec3(a.x,b.x,c.x), v = vec3(a.y,b.y,c.y);
    vec3 h = u*x+v*y;
    vec3 w = max(vec3(0.),.5-u*u-v*v);
    vec3 k = w*w*w;
    vec3 dh = -8.*k*h;
    return 70.*vec3(dot(k*w,h),dot(k*w,x)+dot(dh,u),dot(k*w,y)+dot(dh,v));
}

vec3 billows(vec2 p) {
    // Longitudinal stretch keeps the smaller folds on the same broad ridge.
    p.x += .081*sin(3.12*p.y+1.74*p.x);
    vec3 surge = swell(p*vec2(1.59,.64));
    vec2 curl = vec2(surge.z,-surge.y);
    vec3 fold = swell(p*vec2(3.16,1.29)+.033*curl+.21*surge.x);
    return surge*vec3(1.08,.035,.018)+fold*vec3(.31,.012,.006);
}

// Elliptic GGX profile in reflected angular coordinates. Conserve the
// integrated energy as the normal footprint widens the strip light.
float stripLight(vec2 uv, vec2 size, float variance) {
    vec2 width2 = size*size+variance;
    float d = 1.+dot(uv,uv/width2);
    return size.x*size.y*inversesqrt(width2.x*width2.y)/(d*d);
}

vec3 blood(vec4 water, float dist, vec2 grad, vec2 wave, vec3 V, float sun) {
    float roll = cascade*smoothstep(0.,.16,st.y);
    float strand = cascade*smoothstep(.085,.32,st.y);
    float bank = max(0.,-dist);
    float edge = exp(-17.*bank);

    // Two overlapping backtraces keep the shear bounded, even where the
    // velocity turns abruptly at the splitter. Drift the lattice downstream
    // while the shorter traces carry the local departures from that drift.
    vec2 velocity = mix(water.gb,vec2(0.,4.),roll);
    vec2 drift = vec2(0.,.37);
    vec2 shear = .78*velocity/max(3.65,length(velocity))-drift;
    float t = clock*.73;
    vec2 p = local.xz+vec2(0.,shape.x)-t*drift;
    float f = fract(t);
    vec3 current = mix(billows(p-shear*(f-.5)),billows(p-shear*(fract(t+.5)-.5)),
                       smoothstep(0.,1.,abs(2.*f-1.)));
    vec2 along = velocity/max(.5,length(velocity));
    vec2 across = vec2(along.y,-along.x);
    vec2 slope = grad*(.67*edge-.092*sqrt(edge))+.12*wave;
    slope += mix(current.yz,mat2(across,along)*current.yz,.71);
    float crest = 0., impact = 0.;
    vec2 jet = vec2(0.);
    if (tier==1. && cascade<.5 && local.z<.85) {
        for (int i=0;i<6;i++) {
            vec2 delta = local.xz-mouth[i].xy;
            float r = length(delta);
            if (r<.85) {
                vec3 ring = impactRing(delta,mouth[i]);
                float pool = exp(-4.7*r);
                vec2 radial = delta/max(.01,r);
                vec2 churn = swell(delta*11.+vec2(mouth[i].x,clock*1.41)).yz;
                slope += ring.y*radial+pool*(current.yz+.054*churn);
                crest += ring.z;
                impact += pool;
                float feed = texture2D(state,atlas(vec2(mouth[i].x,3.4),0.)).a;
                jet -= radial*pool*(1.-smoothstep(.12,.68,feed));
            }
        }
    }

    // Roll the surface normal into the sheet frame. Corrugations stretch
    // into long flutes in free fall as the sheet narrows to an ellipse.
    float angle = 6.2831853*st.x;
    float fall = shape.x*3.45-clock*2.83+local.x*2.4;
    float flute = sin(3.*angle+.83*sin(fall)+.43*sin(5.*angle-fall*.64));
    float twist = .24*flute+.085*sin(6.*angle-fall*.71);
    vec3 sheet = surface+vec3(twist*surface.z,.05*cos(fall+angle),-twist*surface.x);
    vec3 N = normalize(mix(vec3(-slope.x,1.,-slope.y),
                           sheet+vec3(-current.y,current.z,0.)*(1.-strand),roll));
    float ndv = clamp(dot(N,V),0.,1.);
    vec3 R = reflect(-V,N);
    float fresnel = .022+.978*pow(1.-ndv,5.);

    // Whole blood is effectively opaque beyond the first millimetre.
    // Only the contact film and the short chord at the edge of a sheet
    // transmit red. Elsewhere the body colour is shallow backscatter.
    float lit = (.31+.69*sun)*smoothstep(-.65,.58,current.x+dot(slope,vec2(.7,.5)));
    vec3 body = mix(vec3(.0086,.00038,.00074),vec3(.028,.0008,.00148),lit);
    float chord = min(abs(cos(angle)),1.28*ndv);
    float film = mix(6.7*bank*clamp(water.r,.75,1.2),
                     1.9*chord*chord*(1.+.24*flute),roll);
    float pathMm = (.038+film)/sqrt(.451+.549*ndv*ndv);
    body += vec3(.24,.0019,.0031)*exp(-vec3(5.9,9.,8.)*pathMm)*(.68+.32*sun);

    // Broad returns and a narrower hot centre share a direction. The
    // variance term filters both without lifting the dark troughs.
    vec3 gx = dFdx(N), gy = dFdy(N);
    float roughness = .012;
    float variance = roughness*roughness+min(.026,.31*(dot(gx,gx)+dot(gy,gy)));
    vec2 uv = vec2(.766*R.x-.643*R.z,dot(R,vec3(.4,.783,.477)));
    vec2 left = uv+vec2(.14+.23*uv.y,.024);
    vec2 right = uv-vec2(.274-.21*uv.y,.136);
    float key = 17.*stripLight(left,vec2(.044,.157),variance)
              + 34.*stripLight(left,vec2(.013,.095),variance);
    float fill = 12.*stripLight(right,vec2(.032,.108),variance)
               + 23.*stripLight(right,vec2(.011,.078),variance);
    float side = 8.*filament(R.x+.73*R.z+.16*R.y,.038)
               + 3.*filament(R.x-.89*R.z-.26*R.y,.029);
    float reflection = .006+(key+fill)*smoothstep(.28,.58,R.y)*(.53+.47*sun)*(1.-strand);
    reflection += side*strand*smoothstep(-.2,.39,R.z)*(.69+.31*sin(fall+angle));
    reflection += (crest+impact)*sheen(R,lightDir,470.,variance)*70.;
    // Gold belongs to the reflection of the incoming jet, never to an
    // emissive annulus in the blood. Only ripples facing the jet catch it.
    float amber = max(0.,dot(R.xz,jet))*smoothstep(.13,.59,R.y);
    amber *= exp(-42.*pow(abs(dot(R.xz,vec2(jet.y,-jet.x))),2.));
    vec3 lights = vec3(1.,.961,.952)*reflection+vec3(5.,2.58,.38)*amber;
    return mix(body,lights,fresnel);
}

void main() {
    vec4 map = texture2D(channels,flowUv);
    vec4 water = texture2D(state,flowUv);
    float dist = wallAt(flowUv,map.r);
    bool fall = cascade>.5;
    if ((!fall && dist>.003) || water.r<.11) discard;
    float phase = smoothstep(.32,.67,water.a);
    if (fall && tier==0. && night>0.) {
        // The receiving reservoir also dyes the unrolled simulation rows
        // behind it. Keep the upstream colour on the airborne part of the jet.
        float feed = texture2D(state,vec2(flowUv.x,atlas(vec2(0.,3.4),0.).y)).a;
        phase *= mix(1.,smoothstep(.12,.68,feed),night*(1.-smoothstep(3.76,4.13,shape.x)));
    }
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
    vec2 splash = vec2(0.);
    if (!fall && tier>0. && local.z<1.4) {
        for (int i=0;i<6;i++) {
            vec2 delta = local.xz-mouth[i].xy;
            float radius = length(delta);
            float contact = exp(-radius*4.3);
            splash += delta/(radius+.003)*contact*(.58+.83*sin(radius*31.-clock*6.5+3.*sin(delta.x*23.+clock*4.)));
        }
    }
    slope += splash;
    vec3 N = normalize(vec3(-slope.x,1.,-slope.y));
    if (fall) {
        N = normalize(mix(N,surface+vec3(ripple.x,ripple.y,ripple.x)*.82,bend));
        rim = mix(rim,1.-max(0.,dot(N,V)),bend);
    }
    vec3 R = reflect(-V,N);
    float fresnel = .036+.964*pow(1.-clamp(dot(N,V),.0,1.),5.);
    vec3 gx=dFdx(N),gy=dFdy(N);
    float variance = min(.032,.21*(dot(gx,gx)+dot(gy,gy)));
    float roughness = .05;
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
    honey += vec3(1.,.995,.975)*optics;
    vec3 color = honey;
    if (phase>0.) color = mix(honey,blood(water,dist,grad,wave,V,sun),phase);
    if (tier>0. && !fall && local.z<-.04) {
        float basin = 10.;
        for(int i=0;i<6;i++) basin=min(basin,length(local.xz-mouth[i].xy)-mouth[i].z-.15);
        if (basin>.004) discard;
    }
    if (tier==2.) color *= 1.-.999*night;
    gl_FragColor = vec4(max(color,vec3(.0)),1.);
    #include <tonemapping_fragment>
    // Preserve the pigment ratios at the toe of the AgX curve while
    // letting AgX roll off neutral reflections.
    vec2 ratio = color.gb/max(.0001,color.r);
    gl_FragColor.gb = mix(gl_FragColor.gb,gl_FragColor.rr*ratio,
                          phase*(1.-smoothstep(.02,.31,ratio.x)));
    float white = smoothstep(.04,.8,optics);
    gl_FragColor.rgb *= mix(vec3(1.045,.923,.083),vec3(1.),max(phase,white));
    #include <colorspace_fragment>
}
