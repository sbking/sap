varying vec3 local;
varying vec3 world;
varying vec3 surface;
varying vec2 st;
void main() {
    local = position;
    world = (modelMatrix*vec4(position,1.)).xyz;
    surface = mat3(modelMatrix)*normal;
    st = uv;
    gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
}
