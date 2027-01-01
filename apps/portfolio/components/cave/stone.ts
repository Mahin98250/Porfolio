import type { MeshStandardMaterial } from "three";

// Project in metres from all three directions. This keeps the bedding level
// and the grain size constant even where eroded shelves fold over the wall.
export const projectStone: MeshStandardMaterial["onBeforeCompile"] = (shader) => {
  shader.vertexShader = "varying vec3 stonePosition;\n" + shader.vertexShader.replace(
    "#include <project_vertex>",
    `#include <project_vertex>
     stonePosition = (modelMatrix * vec4(transformed, 1.)).xyz * .32;`,
  );
  shader.fragmentShader = "varying vec3 stonePosition;\n" + shader.fragmentShader
    .replace("#include <map_fragment>", `
      vec3 weights = abs(inverseTransformDirection(normalize(vNormal), viewMatrix));
      weights *= weights;
      weights *= weights;
      weights /= max(.0001, dot(weights, vec3(1.)));
      vec2 xFace = stonePosition.zy;
      vec2 yFace = stonePosition.xz;
      vec2 zFace = stonePosition.xy;
      diffuseColor *= texture2D(map, xFace) * weights.x
                    + texture2D(map, yFace) * weights.y
                    + texture2D(map, zFace) * weights.z;
    `)
    .replace("#include <roughnessmap_fragment>", `
      float roughnessFactor = roughness * dot(weights, vec3(
        texture2D(roughnessMap, xFace).g,
        texture2D(roughnessMap, yFace).g,
        texture2D(roughnessMap, zFace).g
      ));
    `)
    .replace("#include <normal_fragment_maps>", `
      vec2 gX = texture2D(normalMap, xFace).rg * 2. - 1.;
      vec2 gY = texture2D(normalMap, yFace).rg * 2. - 1.;
      vec2 gZ = texture2D(normalMap, zFace).rg * 2. - 1.;
      vec3 gradient = vec3(0., gX.y, gX.x) * weights.x
                    + vec3(gY.x, 0., gY.y) * weights.y
                    + vec3(gZ, 0.) * weights.z;
      gradient = mat3(viewMatrix) * gradient;
      normal = normalize(normal + normalScale.x * (gradient - normal * dot(gradient, normal)));
    `);
};
