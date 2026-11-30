/**
 * Dev tool (`npm run dev`, then /car-view.html): the built-in 3D car models from a few angles, to
 * check their shape. ?damage=front,rear,left,right (0-1), ?drs, ?wheel, ?eye=x,y,z; ?class=f1|gt3|lmh|drift, ?color=#ff8700 picks the lobby colour's livery.
 */
import * as THREE from 'three';
import { CarModel, type Car3d } from '../render3d/carModel';
import { Gt3Model } from '../render3d/gt3Model';
import { LmhModel } from '../render3d/lmhModel';
import { liveryFor } from '../render/livery';

const params = new URLSearchParams(location.search);
const cls = params.get('class') ?? 'f1';
const livery = liveryFor(params.get('color') ?? '#ff8700');
const out = document.getElementById('out')!;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#8fa3b5');
scene.add(new THREE.HemisphereLight('#e8f1ff', '#4a5a3a', 1.1));
const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
sun.position.set(3, 6, 2);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#5a5d62' }));
scene.add(ground);

const car: Car3d = cls === 'gt3' || cls === 'drift' ? new Gt3Model(livery, { sky: 'day', drift: cls === 'drift' }) : cls === 'lmh' ? new LmhModel(livery, { sky: 'day' }) : new CarModel(livery);
car.update(0, 0, 0, Number(params.get('steer') ?? 0.4), params.has('drs'), 'soft');
scene.add(car.group);
if (params.has('wheel')) car.addSteeringWheel();
const dmg = params.get('damage');
if (dmg) {
  const [frontWing, rearWing, left, right] = dmg.split(',').map(Number);
  car.setDamage({ frontWing, rearWing, left, right });
}

const views: [string, THREE.Vector3, THREE.Vector3, number][] = [
  ['front 3/4', new THREE.Vector3(4.2, 1.9, 3.6), new THREE.Vector3(0.2, 0.4, 0), 40],
  ['rear 3/4', new THREE.Vector3(-4.4, 2.0, -3.4), new THREE.Vector3(-0.3, 0.45, 0), 40],
  ['side', new THREE.Vector3(0, 0.55, 7.5), new THREE.Vector3(0, 0.5, 0), 45],
  ['top', new THREE.Vector3(0, 8, 0.001), new THREE.Vector3(0, 0, 0), 42],
  ['front', new THREE.Vector3(6, 0.7, 0), new THREE.Vector3(0, 0.5, 0), 26],
  ['low front 3/4', new THREE.Vector3(3.2, 0.55, 1.9), new THREE.Vector3(0.6, 0.35, 0), 50],
];
const eye = params.get('eye');
if (eye) {
  car.driverVisible = false;
  // A stand-in for the rear view, to see how the glass sits in the mirrors.
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9ec3e6';
  g.fillRect(0, 0, 64, 8);
  g.fillStyle = '#556';
  g.fillRect(0, 8, 64, 8);
  car.addMirrorGlass(new THREE.CanvasTexture(c));
  const [x, y, z] = eye.split(',').map(Number);
  views.unshift(['eye', new THREE.Vector3(x, y, z), new THREE.Vector3(30, 0.2, 0), 62]);
}
for (const [name, pos, look, fov] of views) {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(800, 450);
  r.outputColorSpace = THREE.SRGBColorSpace;
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 0.02, 100);
  cam.position.copy(pos);
  if (name === 'top') cam.up.set(1, 0, 0);
  cam.lookAt(look);
  r.render(scene, cam);
  r.domElement.title = name;
  out.append(r.domElement);
}
