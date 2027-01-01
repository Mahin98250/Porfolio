import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { PlaneGeometry, type ShaderMaterial, type Texture } from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

// Clip the reflection at the actual waterline. The rock floor intersects
// this plane, so the banks change shape with the limestone cross-section.
export function EntrancePool({ normal }: { normal: Texture }) {
  const pool = useMemo(() => {
    const width = window.innerWidth < 760 ? 384 : 1024;
    const mirror = new Reflector(new PlaneGeometry(12, 21), {
      textureWidth: width, textureHeight: width, multisample: 0,
      clipBias: 0.0004,
      shader: {
        name: "CavePool",
        uniforms: {
          textureMatrix: { value: null }, tDiffuse: { value: null }, color: { value: null },
          relief: { value: null }, seconds: { value: 0 },
        },
        vertexShader: `
          uniform mat4 textureMatrix;
          varying vec4 projected;
          varying vec3 surface;
          void main() {
            surface = (modelMatrix * vec4(position, 1.)).xyz;
            projected = textureMatrix * vec4(position, 1.);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
          }`,
        fragmentShader: `
          uniform sampler2D tDiffuse, relief;
          uniform float seconds;
          varying vec4 projected;
          varying vec3 surface;
          void main() {
            vec2 st = surface.xz;
            vec2 drift = vec2(.005, .018) * seconds;
            vec2 wave = texture2D(relief, st * vec2(.08,.22) + drift).rg
                      + texture2D(relief, st.yx * vec2(.14,.04) - drift.yx).gr - 1.;
            float ripple = length(st - vec2(1.1, 7.6));
            wave.y += .14 * cos(44. * ripple - seconds * 4.) * exp(-ripple * 2.);
            vec3 eye = normalize(cameraPosition - surface);
            float fresnel = pow(1. - clamp(eye.y + wave.y * .09, 0., 1.), 5.);
            vec2 screen = projected.xy / projected.w + wave * vec2(.018, .048);
            vec3 reflection = texture2D(tDiffuse, clamp(screen, .001, .999)).rgb;
            vec3 water = vec3(.003,.011,.014) + reflection * (.14 + .79 * fresnel);
            gl_FragColor = vec4(water, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      },
    });
    const shader = mirror.material as ShaderMaterial;
    shader.uniforms.relief!.value = normal;
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.set(0, -1.56, 5.5);
    return mirror;
  }, [normal]);

  useFrame(({ camera, clock }) => {
    pool.visible = camera.position.z > -4;
    (pool.material as ShaderMaterial).uniforms.seconds!.value = clock.elapsedTime;
  });
  useEffect(() => () => {
    pool.geometry.dispose();
    pool.dispose();
  }, [pool]);
  return <primitive object={pool} />;
}
