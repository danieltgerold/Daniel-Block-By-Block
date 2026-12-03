import { getFaceTexture } from './block-assets.js';
import * as THREE from 'three';
import { DAY_LENGTH } from './world-clock.js';
import { nightSkyLoss } from './world-light.js';
import { setSkyLoss } from './daylight-material.js';

const TAU = Math.PI * 2;
const horizon = {
  day: new THREE.Color('#d1e9ec'), twilight: new THREE.Color('#e7a178'), night: new THREE.Color('#222f4c'),
};
const zenith = {
  day: new THREE.Color('#82badb'), twilight: new THREE.Color('#596083'), night: new THREE.Color('#091227'),
};
const fog = {
  day: new THREE.Color('#c6dfe9'), twilight: new THREE.Color('#bb8d83'), night: new THREE.Color('#1d2944'),
};
const blendColor = (out, colors, day, twilight) => out.copy(colors.night).lerp(colors.day, day).lerp(colors.twilight, twilight);
const smooth = THREE.MathUtils.smoothstep;

function stars() {
  const positions = [];
  let seed = 47053;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 650; i++) {
    const y = random(), radial = Math.sqrt(1 - y * y), angle = random() * TAU;
    positions.push(300 * Math.cos(angle) * radial, 300 * y, 300 * Math.sin(angle) * radial);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({
    color: '#e9efff', size: 1.5, sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false, fog: false,
  }));
}

export class WorldSky {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.name = 'Day and night sky';
    this.colors = { horizon: { value: new THREE.Color() }, zenith: { value: new THREE.Color() } };
    const shell = new THREE.Mesh(new THREE.SphereGeometry(350, 24, 12), new THREE.ShaderMaterial({
      uniforms: this.colors, side: THREE.BackSide, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec3 ray; void main(){ ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 horizon; uniform vec3 zenith; varying vec3 ray;
        void main(){
          float height=smoothstep(0.,.82,normalize(ray).y);
          gl_FragColor=vec4(mix(horizon,zenith,height),1.);
          #include <colorspace_fragment>
        }`,
    }));
    this.stars = stars();
    const body = (size, color) => {
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({
        color, fog: false, depthTest: false, depthWrite: false,
      }));
      return quad;
    };
    this.sun = body(29, '#ffedb9');
    this.moon = body(21, '#ffffff');
    this.moon.material.map = getFaceTexture('moon');
    this.moon.material.map.minFilter = THREE.NearestFilter;
    this.moon.material.alphaTest = .5;
    for (const [node, order] of [[shell, 0], [this.stars, 1], [this.sun, 2], [this.moon, 2]]) {
      node.renderOrder = order;
      node.frustumCulled = false;
      this.root.add(node);
    }
    // A separate sky pass layers the stars behind all world geometry.
    this.scene = scene;
    this.skyScene = new THREE.Scene();
    this.skyScene.add(this.root);
  }
  update(clock, camera, dimension) {
    const angle = clock.phase / DAY_LENGTH * TAU;
    const altitude = Math.sin(angle), east = Math.cos(angle);
    const day = smooth(altitude, -.12, .3);
    const twilight = (1 - smooth(Math.abs(altitude), .015, .36)) * .8;
    this.root.position.copy(camera.position);
    this.sun.position.set(east * 280, altitude * 280, 0);
    this.moon.position.copy(this.sun.position).negate();
    this.sun.visible = altitude > -.075;
    this.moon.visible = altitude < .055;
    this.sun.lookAt(camera.position);
    this.moon.lookAt(camera.position);
    this.stars.material.opacity = 1 - smooth(altitude, -.25, .065);
    this.stars.visible = this.stars.material.opacity > .001;
    blendColor(this.colors.horizon.value, horizon, day, twilight);
    blendColor(this.colors.zenith.value, zenith, day, twilight);
    blendColor(this.scene.fog.color, fog, day, twilight);
    this.brightness = .18 + day * .82 + twilight * .08 * (1 - day);
    this.skyLoss = nightSkyLoss(clock.phase);
    if(dimension==='third-temple') {
      this.colors.horizon.value.set('#0000aa');this.colors.zenith.value.set('#0000aa');this.scene.fog.color.set('#0000aa');
      this.sun.visible=this.moon.visible=this.stars.visible=false;this.brightness=1;this.skyLoss=0;
    }
    setSkyLoss(this.skyLoss);
  }
}
