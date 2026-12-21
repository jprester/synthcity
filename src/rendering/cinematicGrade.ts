import { Vector3 } from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Grade linear HDR before FXAA and bloom. Keep bright signs above 1 so
// their light still spreads through the original bloom pass.
export function cinematicGrade(): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      contrast: { value: 1.06 },
      saturation: { value: 0.91 },
      highlights: { value: 1.12 },
      tint: { value: new Vector3(1, 1, 1) },
    },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform float contrast, saturation, highlights;
      uniform vec3 tint;
      void main() {
        vec4 scene = texture2D(tDiffuse,vUv);
        vec3 c = max(scene.rgb,vec3(0.));
        // Shift blue spill towards petrol, leaving warm lights intact.
        float blue = max(0., c.b - c.g);
        c += vec3(-0.045,0.16,-0.17) * blue;
        float y = max(dot(c,vec3(0.2126,0.7152,0.0722)),0.00001);
        c = mix(vec3(y),c,saturation) * tint;
        c *= pow(clamp(y/0.04,0.002,4.),contrast-1.);
        c *= mix(1.,highlights,smoothstep(0.025,0.45,y));
        gl_FragColor = vec4(max(c,vec3(0.)),scene.a);
      }`,
  });
}
