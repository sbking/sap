uniform float tier;
uniform float cascade;
uniform vec3 mouth[6];
varying vec3 local;
varying vec3 world;
varying vec3 surface;
varying vec2 st;
varying vec2 flowUv;
varying vec2 shape;
void main() {
    st = uv;
    local = position;
    surface = normal;
    flowUv = atlas(local.xz,tier);
    shape = vec2(0.);
    if (cascade<.5) {
        flowUv.y = clamp(flowUv.y,tier/3.+.00054,(tier+1.)/3.-.00054);
        vec4 water = texture2D(state,flowUv);
        float d = wallAt(flowUv,texture2D(channels,flowUv).r);
        float edge = exp(24.*min(0.,d));
        float bulge = .024*edge + .008*sin(local.z*7.-clock*2.+local.x*3.);
        float amplitude = clamp(water.r,0.,1.45);
        local.y = -.037 + bulge + (amplitude-1.)*.126;
        if (tier>0. && local.z<1.4) {
            for(int i=0;i<6;i++) {
                vec2 delta = local.xz-mouth[i].xy;
                float r = length(delta);
                float lift = exp(-r*6.)*(.132+.084*cos(r*26.-clock*6.));
                #ifdef BASALT_SPILLWAY
                if (water.a>.32 && r<.85) {
                    float red = smoothstep(.32,.67,water.a);
                    lift = mix(lift,impactRing(delta,mouth[i]).x,red);
                }
                #endif
                local.y += lift;
            }
        }
        float end = tier==0. ? 3.5 : 8.2;
        if (tier<2.) local.y = mix(local.y,-.053,smoothstep(end-.21,end-.01,local.z));
    } else {
        // The parameterised stream is a rounded sheet at the spillway
        // and necks down to an elliptical strand in free fall.
        float radius = position.y;
        float end = position.z;
        float angle = st.x*6.2831853;
        float u = st.y, bend = min(1.,u*4.);
        float turn = 1.5707963*bend;
        float v = max(0.,(u-.25)/.75);
        float depth = .367*(1.-cos(turn))+3.932*v;
        float slip = .421*sin(turn);
        float a = sin(angle), b = cos(angle);
        flowUv = atlas(vec2(position.x+mix(.89,.54,bend*bend)*radius*a,end),tier);
        flowUv.y += mix(-.02,(tier==0. ? 3.8 : 3.)*.984,depth/4.299)/36.;
        vec4 water = texture2D(state,vec2(.5+position.x/12.,flowUv.y));
        float pulse = .047*sin(10.*depth-clock*4.+position.x*5.)+.023*sin(depth*21.-clock*6.);
        float throat = .183+.817*exp(-depth*2.7);
        throat += .173*smoothstep(3.77,4.31,depth);
        throat *= (1.+pulse*bend)*smoothstep(.025,.33,water.r);
        float width = radius*throat;
        float thick = mix(.097,min(.117,radius*.327)*(.84+.3*exp(-1.4*depth)+pulse),bend);
        #ifdef BASALT_SPILLWAY
        if (water.a>.32) {
            // Keep the landing and the channel tangent fixed while drawing
            // the sheet closer to the basalt and stretching its cross section.
            float red = smoothstep(.32,.67,water.a);
            depth -= red*.18*(1.-cos(turn)-v);
            slip = mix(slip,.19*sin(turn)+.231*(1.-exp(-1.55*depth)),red);
            float stretch = red*(1.-exp(-depth*3.));
            width *= 1.+.32*stretch;
            thick *= 1.-.61*stretch;
            flowUv.x = mix(flowUv.x,.5+(position.x+radius*a)/12.,red*(1.-bend));
        }
        #endif
        float roundness = smoothstep(0.,.8,bend);
        float profile = mix(sign(b)*pow(abs(b),.12),b,roundness);
        float lobe = 1.+(.057*sin(4.*angle+depth*3.-clock*1.81)+.035*sin(angle*6.-depth*2.))*bend;
        local = vec3(position.x+width*a*lobe+.027*sin(position.x*4.+depth*2.-clock)*bend,
            -.15-depth+cos(turn)*thick*profile,
            end-.027+slip+sin(turn)*thick*profile+.028*sin(depth*1.73+clock)*bend);
        surface = normalize(vec3(a*mix(pow(abs(a),9.),1.,roundness)/max(.01,width),b*cos(turn)/thick,b*sin(turn)/thick));
        shape = vec2(depth,radius);
    }
    world = (modelMatrix*vec4(local,1.)).xyz;
    gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
}
