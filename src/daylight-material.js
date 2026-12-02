const skyLoss = { value: 0 };
const variants = new WeakMap();
const baseOf = new WeakMap();
const textureDetails = new WeakMap();
export const registerDistantTexture=(texture,detail)=>textureDetails.set(texture,detail);

export function setDaylight(brightness) { skyLoss.value = (1 - brightness) * 11; }
export function setSkyLoss(value) { skyLoss.value = value; }

export function litMaterial(material, tint = [15, 0]) {
  material.defaultAttributeValues = { ...material.defaultAttributeValues, voxelLight: [-1, 0] };
  material.userData.daylight = true;
  material.customProgramCacheKey = () => 'voxel-light';
  material.onBeforeCompile = shader => {
    shader.uniforms.skyLoss = skyLoss;
    shader.uniforms.entityLight = { value: tint };
    shader.vertexShader = 'attribute vec2 voxelLight; varying vec2 vVoxelLight;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvVoxelLight = voxelLight;',
    );
    // Horizontal fog hides the circular streaming edge even at wide FOV.
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', `
      #ifdef USE_FOG
        vFogDepth = distance(cameraPosition.xz, (modelMatrix * vec4(transformed, 1.0)).xz);
      #endif`);
    shader.fragmentShader = 'uniform float skyLoss; uniform vec2 entityLight; varying vec2 vVoxelLight;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 light = vVoxelLight.x < 0.0 ? entityLight : vVoxelLight;
        float lightLevel = max(light.x - skyLoss, light.y) / 15.0;
        outgoingLight *= .065 + .935 * pow(clamp(lightLevel, 0.0, 1.0), 1.42);
        #include <opaque_fragment>`);
  };
  return material;
}

export function entityMaterial(material, tint, hurt = false, distant=false) {
  if (Array.isArray(material)) {
    const key = [tint[0],tint[1],hurt,distant].join(',');
    if (!variants.has(material)) variants.set(material, new Map());
    const cache = variants.get(material);
    if (!cache.has(key)) cache.set(key, material.map(part => entityMaterial(part,tint,hurt,distant)));
    const result = cache.get(key);
    baseOf.set(result, material);
    return result;
  }
  const base = baseOf.get(material) ?? material;
  if (!base?.userData.daylight) return base;
  const detail=distant ? textureDetails.get(base.map) : null;
  if (!hurt && !detail && tint[0]===15 && tint[1]===0) return base;
  if (!variants.has(base)) variants.set(base, new Map());
  const cache = variants.get(base), key = [tint[0],tint[1],hurt,Boolean(detail)].join(',');
  if (!cache.has(key)) {
    const variant = litMaterial(base.clone(),tint);
    if (detail) variant.map=detail;
    cache.set(key, variant); baseOf.set(variant, base);
  }
  const variant = cache.get(key);
  variant.color.copy(base.color);
  if (hurt) { variant.color.g *= .48; variant.color.b *= .48; }
  return variant;
}

export function shadeEntity(object,world,position,hurt=false,distant=false) {
  const light = world.light.levels(Math.floor(position.x), Math.floor(position.y), Math.floor(position.z));
  object.traverse(node => {
    if (!node.isMesh || !node.material) return;
    node.material = entityMaterial(baseOf.get(node.material) ?? node.material,light,hurt,distant);
  });
}

export function disposeOwnedEntityMaterial(material) {
  for (const variant of variants.get(material)?.values() ?? []) variant.dispose();
  variants.delete(material);
  material.dispose();
}
