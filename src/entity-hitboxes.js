import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { playerBounds } from './voxel-world.js';

// All entities use the same bounds function as physical collision. No rig yaw,
// model scale guesses, or camera-space geometry participates in these outlines.
export class EntityHitboxes {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'Entity Collision Boxes';
    this.group.visible = false;
    scene.add(this.group);
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const edges = new THREE.EdgesGeometry(cube);
    this.geometry = new LineSegmentsGeometry().fromEdgesGeometry(edges);
    cube.dispose();
    edges.dispose();
    // Screen-space width remains legible at a distance. A small depth bias
    // helps at the grass surface, while normal depth testing hides occluded lines.
    this.material = new LineMaterial({ color: '#eef9ff', linewidth: 2, depthTest: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.lines = new Map();
  }
  update(entities, cameraMode, enabled) {
    this.group.visible = enabled;
    const live = new Set(entities.map(entity => entity.id));
    for (const [id, line] of this.lines) if (!live.has(id)) { line.removeFromParent(); this.lines.delete(id); }
    for (const line of this.lines.values()) line.visible = false;
    if (!enabled) return;
    for (const entity of entities) {
      if (entity.local && cameraMode === 0) continue;
      let line = this.lines.get(entity.id);
      if (!line) {
        line = new LineSegments2(this.geometry, this.material);
        line.renderOrder = 3;
        line.name = `Hitbox ${entity.id}`;
        this.lines.set(entity.id, line); this.group.add(line);
      }
      const { min, max } = entity.bounds ?? playerBounds(entity);
      line.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
      line.scale.set(max.x - min.x, max.y - min.y, max.z - min.z);
      line.visible = true;
    }
  }
  dispose() { this.group.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}
