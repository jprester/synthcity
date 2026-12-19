import { Vector3, BufferGeometry, Float32BufferAttribute, MeshPhongMaterial } from 'three';
import { ROAD_HALF, STREET_HEIGHT } from '../generation/roads.ts';
import { CELL_SIZE, ROAD_WIDTH } from '../generation/world.ts';
import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';

// Ground instances are XY tiles rotated -90° about X. The road surface is
// 20 m wide at y=.08. Meet its edge exactly, with a 14 cm curb and dropped
// corners aligned to the zebra stripes (10.45..13.15 m from road centre).
const half = CELL_SIZE / 2 - ROAD_HALF;
export function sidewalkGeometry(standaloneRoads = false) {
  const positions = [0, 0, 0.22];
  const indices: number[] = [];
  for (let side = 0; side < 4; side++) {
    const point = (x: number, y: number, h: number) => {
      for (let i = 0; i < side; i++) [x, y] = [-y, x];
      positions.push(x, y, h);
    };
    // Classic and daylight have no RoadKit. Fill the space between
    // adjacent curbs with four asphalt trapezoids in the same draw.
    if (standaloneRoads) {
      const i = positions.length / 3,
        outer = CELL_SIZE / 2;
      point(-outer, -outer, STREET_HEIGHT);
      point(outer, -outer, STREET_HEIGHT);
      point(half, -half, STREET_HEIGHT);
      point(-half, -half, STREET_HEIGHT);
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    let previous = 0;
    for (const offset of [0, 0.45, 3.2, 4.35, 2 * half - 4.35, 2 * half - 3.2, 2 * half - 0.45, 2 * half]) {
      const x = offset - half;
      const end = half - Math.abs(x);
      const h = end < 3.3 ? 0.085 : 0.22;
      const next = positions.length / 3;
      point(x, -half, 0);
      point(x, -half, h);
      point((x * (half - 1.75)) / half, -half + 1.75, 0.22);
      if (previous) {
        indices.push(
          previous,
          next,
          next + 1,
          previous,
          next + 1,
          previous + 1,
          previous + 1,
          next + 1,
          next + 2,
          previous + 1,
          next + 2,
          previous + 2,
          previous + 2,
          next + 2,
          0,
        );
      }
      previous = next;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// The same colour function runs on lamp heads and both sides of the curb.
// Quantise to a street segment, so the two pavements agree at tile boundaries.
export const STREET_GLSL = /* glsl */ `
  uniform float streetSeed;
  float streetHash(vec2 p) {
    vec3 q=fract(vec3(p.xyx+streetSeed)*vec3(.1031,.103,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float streetNoise(vec2 p) {
    vec2 i=floor(p),f=fract(p);
    vec2 u=f*f*(3.-2.*f);
    return mix(mix(streetHash(i),streetHash(i+vec2(1.,0.)),u.x),
      mix(streetHash(i+vec2(0.,1.)),streetHash(i+1.),u.x),u.y);
  }
  vec3 fixture(vec2 world, bool east) {
    vec2 grid=floor((world+${ROAD_WIDTH / 2}.)/${CELL_SIZE}.+.5);
    float h=streetHash(grid+(east?vec2(13.,59.):vec2(71.,2.)));
    return mix(vec3(1.,.52,.23),vec3(.49,.81,1.),smoothstep(.48,.62,h))*(.8+.4*h);
  }
`;

const concrete = /* glsl */ `
  uniform vec3 streetAmbient;
  varying vec3 vStreet;
  varying vec2 vBlock;
  float band(float d,float radius,float aa) {
    return 1.-smoothstep(radius-aa,radius+aa,abs(d));
  }
  float joint(vec2 q,vec2 aa) {
    vec2 d=abs(fract(q+.5)-.5);
    // Integrate the narrow joint over the pixel, so it loses coverage
    // instead of becoming a row of dark dots at a grazing angle.
    vec2 line=(clamp(.004-d,-aa,aa)-clamp(-.004-d,-aa,aa))/(2.*aa);
    line*=1.-smoothstep(vec2(.025),vec2(.12),aa);
    return max(line.x,line.y);
  }
  vec3 paving() {
    vec2 p=vStreet.xz;
    vec2 q=abs(vBlock);
    bool east=q.y>q.x;
    float edge=${half}.-max(q.x,q.y);
    float s=east?vBlock.x:vBlock.y;
    float along=abs(s);
    float corner=${half}.-along;
    vec2 footprint=max(fwidth(p),vec2(.001));
    float aa=.55*(east?footprint.y:footprint.x);
    float az=.55*(east?footprint.x:footprint.y);
    float pixel=max(aa,az);
    #ifdef STANDALONE_ROADS
    if(edge<0.){
      float x=edge+10.;
      float alongRoad=corner+10.;
      float lanes=band(x-3.65,.085,aa)*band(mod(s+4.75,9.5)-4.75,1.9,az);
      vec3 paint=vec3(.23,.27,.3)*(lanes+band(x-7.2,.09,aa))+vec3(.57,.33,.06)*band(x-.22,.075,aa);
      paint*=smoothstep(10.,10.4,alongRoad);
      paint+=vec3(.24,.28,.31)*band(alongRoad-11.8,1.35,az)*band(mod(x+.6,1.2)-.6,.33,aa)*step(x,7.);
      // Coverage of subpixel lane paint disappears at high altitude.
      paint*=1.-smoothstep(.15,.95,aa);
      return (vec3(.054,.066,.079)+paint)*streetAmbient;
    }
    #endif
    float closeUp=1.-smoothstep(.06,.38,pixel);
    vec2 tiles=(vBlock+vec2(${half}.))/1.5;
    // Continuous aggregate across pours. Only the concrete has joints.
    float surface=.96;
    float grooves=.32*joint(tiles,footprint*.37)+.16*joint(tiles/4.,footprint*.092);
    float mottling=streetNoise(p*6.);
    float wear=streetHash(floor(p*72.));
    surface+=.18*(mottling-.5)*closeUp+.46*(wear-.5)*(1.-smoothstep(.005,.034,pixel));
    surface*=.72+.35*streetNoise(p*.54)+.20*streetNoise(p*2.7);
    // Continuous curb and recessed channel.
    float kerb=1.-smoothstep(.31-aa,.31+aa,edge);
    surface=mix(surface,1.8,kerb);
    surface*=1.-.75*band(edge-.35,.042,aa)*(1.-smoothstep(.1,.45,aa));
    surface+=.55*band(edge-.04,.022,aa)*closeUp;
    if(vStreet.y<.21 && corner>4.4) surface*=.43;
    vec3 tint=vec3(.62,.78,.9);
    // Yellow tactile blister paving at the dropped crossings.
    float dots=length(fract(vec2(edge,s)*14.)-.5);
    float tactile=band(edge-.88,.32,aa)*band(corner-1.95,1.22,az);
    float guide=band(edge-2.85,.14,aa)*smoothstep(2.5,3.,corner)*(1.-smoothstep(.2,.8,aa));
    float ridge=band(fract(edge*21.)-.5,.2,aa*21.);
    float inlay=max(tactile,guide);
    surface*=1.-grooves*(1.-kerb)*(1.-inlay);
    tint=mix(tint,vec3(2.6,1.4,.28),inlay);
    surface+=closeUp*(tactile*band(dots,.27,pixel*14.)+guide*ridge)*.44;
    // Cast-iron utility covers. Offset them per street, away from ramps.
    vec2 cover=vec2(edge-1.68,mod(s+12.+floor(streetHash(floor(p-vBlock+.5))*5.),24.)-12.);
    float r=length(cover);
    if(r<.55 && corner>4.) {
      float metal=.39+.24*joint(vec2(cover.x+cover.y,cover.x-cover.y)*11.,vec2(pixel*12.));
      surface=mix(surface,metal,band(r,.43,pixel)*closeUp);
      surface+=closeUp*(.7*band(r-.44,.015,pixel)-.32*band(r-.395,.018,pixel));
    }
    // Light falls off across and along the sidewalk. Keep intersections
    // dark between the lamps except for signals and actual shop signs.
    vec2 delta=vec2(edge+1.8,along-38.);
    vec3 pool=fixture(p,east)*(.12*exp(-dot(delta,delta*vec2(.023,.011)))+.016*exp(-length(delta)*.09));
    vec3 spill=signLight(vStreet,vec3(0.,1.,0.),0.);
    vec3 light=streetAmbient*.16+.58*spill;
    #ifndef STANDALONE_ROADS
    light+=pool;
    #else
    // Keep fine slab variation from sparkling across distant daytime blocks.
    surface=mix(surface,1.,smoothstep(.25,1.2,pixel));
    #endif
    return light*tint*surface;
  }
`;

export function sidewalkMaterial(seed: number, day: boolean, standaloneRoads: boolean) {
  const material = new MeshPhongMaterial({
    emissive: 0xffffff,
    emissiveIntensity: 0.2,
    color: 0,
    specular: 0,
  });
  if (standaloneRoads) material.defines = { STANDALONE_ROADS: 1 };
  material.customProgramCacheKey = () => 'city-sidewalk';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, signLightUniforms, {
      streetSeed: { value: seed },
      streetAmbient: { value: day ? new Vector3(0.27, 0.19, 0.13) : new Vector3(0.052, 0.078, 0.11) },
    });
    shader.vertexShader =
      'varying vec3 vStreet; varying vec2 vBlock;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vStreet=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
      vBlock=vec2(position.x,-position.y);`,
      );
    shader.fragmentShader =
      SIGN_LIGHT_GLSL +
      STREET_GLSL +
      concrete +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance *= paving()*5.;',
      );
  };
  return material;
}
