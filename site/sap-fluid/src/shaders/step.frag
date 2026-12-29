uniform float dt;
uniform vec4 touch; // metres, impulse
uniform vec4 supply; // growth front and the three valve settings
uniform vec3 dye; // upstream and both landings
uniform float surge;
uniform bool seed;
varying vec2 at;

vec4 sampleState(vec2 uv, vec4 center) {
    vec4 s = texture2D(state,uv);
    // Unwetted banks are reflecting boundaries for the pressure gradient.
    return s.r<.001 ? vec4(center.r,0.,0.,center.a) : s;
}

void main() {
    vec4 map = texture2D(channels,at);
    float d = wallAt(at,map.r);
    if (d>0.) {
        // Extrapolate pigment one cell past a no-flux wall so bilinear
        // interpolation never pulls an amber seam out of the dry stone.
        float pigment = 0.;
        if (d<cell*1.55 && !seed) {
            vec2 off = vec2(cell)/domain;
            vec4 l = texture2D(state,at-vec2(off.x,0.)), r = texture2D(state,at+vec2(off.x,0.));
            vec4 b = texture2D(state,at-vec2(0.,off.y)), t = texture2D(state,at+vec2(0.,off.y));
            pigment = (l.a*l.r+r.a*r.r+b.a*b.r+t.a*t.r)/max(.001,l.r+r.r+b.r+t.r);
        }
        gl_FragColor=vec4(0.,0.,0.,pigment);
        return;
    }

    vec2 p = at*domain;
    float route = floor(map.a);
    float along = fract(map.a);
    float pressure = 1.;
    if (route==1.) pressure = 1.-smoothstep(supply.x-.1,supply.x+.09,along);
    if (route>=2.) {
        float close = route==2. ? supply.y : route==3. ? supply.z : supply.w;
        float start = route==2. ? .286 : route==3. ? .29 : .117;
        pressure = 1.-smoothstep(1.05-close*(1.05-start),1.16-close*(1.05-start),along);
    }
    if (pressure<=.002) { gl_FragColor=vec4(0.); return; }

    vec2 h = cell / domain;
    vec2 x = vec2(h.x,0.), y = vec2(0.,h.y);
    vec2 tangent = map.gb;
    vec2 bank = vec2(
        wallAt(at+x,texture2D(channels,at+x).r)-wallAt(at-x,texture2D(channels,at-x).r),
        wallAt(at+y,texture2D(channels,at+y).r)-wallAt(at-y,texture2D(channels,at-y).r));
    bank /= max(length(bank),.001);
    float rim = exp(13.*d);
    // The slope drives one viscous flow. Pigment never affects acceleration,
    // viscosity, depth or wetting. The falls occupy rows 12–15.8 and 24–27.
    float fall = step(12.,p.y)*(1.-step(15.8,p.y))+step(24.,p.y)*(1.-step(27.,p.y));
    vec2 gravity = tangent*(3.9+surge*.85+fall*3.5)*(1.-.72*rim);
    float crown = 1. + .13*rim + .04*sin(4.9*p.y-clock*2.) + surge*.18;
    vec4 c = texture2D(state,at);
    if (seed) {
        float phase = mix(dye.x,dye.y,smoothstep(12.3,15.3,p.y));
        phase = mix(phase,dye.z,smoothstep(24.3,26.8,p.y));
        gl_FragColor=vec4(pressure*crown,gravity,phase);
        return;
    }

    vec4 l = sampleState(at-x,c), r = sampleState(at+x,c);
    vec4 b = sampleState(at-y,c), t = sampleState(at+y,c);
    vec2 back = clamp(at-c.gb*dt/domain,h*.5,1.-h*.5);
    vec4 upstream = texture2D(state,back);
    if (upstream.r<.02 || wallAt(back,texture2D(channels,back).r)>0.) upstream=c;

    // Semi-Lagrangian shallow water with a viscous Laplacian, hydrostatic
    // pressure and capillary smoothing. The bed exchanges fluid with the
    // reservoir so the narrow outlets can continuously spill.
    vec4 mean = .25*(l+r+b+t);
    vec2 velocity = mix(upstream.gb,mean.gb, min(.46,dt*24.));
    velocity += (gravity-velocity)*(1.-exp(-9.*dt));
    velocity -= vec2(r.r-l.r,t.r-b.r)*(.54*dt/cell);
    vec2 offset = p-touch.xy;
    float force = exp(-dot(offset,offset)*8.);
    velocity += (touch.zw+offset*19.)*force*dt*6.;
    velocity -= bank*max(0.,dot(velocity,bank))*smoothstep(-.17,0.,d);
    velocity *= 1.-.21*rim;
    float div = (r.g-l.g+t.b-b.b)/ (2.*cell);
    float depth = upstream.r - dt*.065*c.r*div;
    depth += (mean.r-c.r)*min(.26,dt*12.);
    depth -= force*dt*2.65;
    depth = mix(depth,crown*pressure,1.-exp(-dt*7.));
    // A cross-stream mixing stencil transports dye into the slower
    // boundary layer without sampling a neighbouring dry channel.
    vec2 crossFlow = vec2(-tangent.y,tangent.x)*3.*h;
    vec4 left = sampleState(at-crossFlow,c), right = sampleState(at+crossFlow,c);
    float phase = mix(upstream.a,mean.a,dt*5.);
    phase = mix(phase,.5*(left.a+right.a),dt*15.);
    if (p.y<.28) phase = dye.x;
    // A landing can be fed before the leading edge reaches the lip.
    // Injection is local in space, so a moving boundary rides the flow.
    float feed1 = smoothstep(13.05,15.5,p.y)*(1.-smoothstep(15.95,16.5,p.y));
    float feed2 = smoothstep(24.65,26.8,p.y)*(1.-smoothstep(27.05,27.6,p.y));
    phase = mix(phase,dye.y,1.-exp(-feed1*dt*17.));
    phase = mix(phase,dye.z,1.-exp(-feed2*dt*17.));
    // Slow mixing at the edges of the plunge pools clears trapped eddies.
    float pools = smoothstep(15.55,15.92,p.y)*(1.-smoothstep(16.8,18.6,p.y));
    phase = mix(phase,dye.y,1.-exp(-pools*dt*3.5));
    gl_FragColor = vec4(clamp(depth,0.,1.55),clamp(velocity,-7.,7.),clamp(phase,0.,1.));
}
