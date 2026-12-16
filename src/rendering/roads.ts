import { MeshBasicMaterial } from 'three';
import { CELL_SIZE } from '../generation/world.ts';
import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';

// how strongly the wet asphalt takes the signs' light
const ROAD_SPILL = 0.16;

// Each segment shares its motion parameters with its wet light footprints.
// x = longitudinal phase, y = elevated, z = eastbound axis, w = local tint.
const flow = `
  uniform float worldTime;
  const float span = ${CELL_SIZE}.0;
  float wrapRoad(float s) { return mod(s + .5*span,span)-.5*span; }
  float wave(float lane,vec4 road){
    float express = road.y;
    float speed = mix(span/12., 23.+4.*sign(lane),express);
    float stagger = (abs(lane) > 3.5 ? 2.5 : -2.5) * sign(lane);
    return wrapRoad(worldTime*speed+road.x+stagger*(1.+express));
  }
  float variation(float slot,float lane,vec4 road){
    float id=mod(slot+4.,8.);
    return (fract(road.x*.23+id*id*.139+lane*.32)-.5)*mix(2.4,6.,road.y);
  }
  float spacing(float elevated){return mix(11.,span/8.,elevated);}
`;

// Intersections share the same 12 second cycle as the platoons. Road
// markings and reflections are evaluated only on the narrow road strips.
const asphalt = `
  float stripe(float d,float width,float aa){
    return 1.-smoothstep(width-aa,width+aa,abs(d));
  }
  float grit(vec2 p){
    vec3 v = fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
    v += dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
  }
  vec3 footprints(vec2 p,vec4 road,float wet,float farLight){
    float x=abs(p.x),deck=road.y;
    // Nearest car in this lane, with a gap between ground platoons.
    float lane=(p.x<0.?-1.:1.)*(x<3.65?1.9:5.4);
    float dx=x-abs(lane);
    float dz=wrapRoad(p.y*sign(lane)-wave(lane,road));
    float pitch=spacing(deck);
    float slot=floor(dz/pitch+.5);
    if(deck<.5) slot=clamp(slot,-2.,2.);
    dz-=slot*pitch+variation(slot,lane,road);
    float front=step(0.,dz);
    vec3 lampColor=mix(vec3(1.,.008,.002),vec3(.16,.29,.4),front);
    float d=abs(dz)-2.15;
    float spread= .78+.065*max(0.,d);
    float pool=exp(-dx*dx/(spread*spread)-abs(d)*mix(.48,.30,front));
    float core=exp(-4.*dx*dx-2.*abs(d));
    // Above the rooftops the bulbs are subpixel. Widen their pools
    // gradually so moving red and white streams still read at a distance.
    float river=exp(-.30*dx*dx-.20*abs(d));
    return lampColor*(wet*(.14*pool+.32*core)+farLight*.54*river);
  }
  vec3 pavement(vec2 p,vec4 road){
    float x=abs(p.x), z=abs(p.y);
    float deck=road.y;
    float aa=clamp(fwidth(p.x)*.55,.025,.75);
    float az=clamp(fwidth(p.y)*.55,.025,.8);
    float junction=(1.-deck)*(1.-smoothstep(9.8,10.2,z));
    if(road.z>.5 && deck<.5 && z<10.) discard;
    float grain=mix(grit(floor(p*vec2(13.,4.))),.5,smoothstep(.04,.5,aa));
    float ripple=sin(p.x*3.+sin(p.y*1.6)+sin(p.y*11.)*.38);
    float wet=(.5+.85*grain+.32*ripple);
    vec3 light=mix(vec3(.018,.075,.12),vec3(.18,.024,.064),smoothstep(.55,.95,road.w));
    vec3 c=vec3(.004,.008,.013)*wet;
    // Broken vertical streaks of facade light and regularly spaced lamps.
    float lamp=abs(z-38.);
    c+=light*wet*(.12+.55*pow(x/10.,3.))*(.6+.4*ripple);
    c+=vec3(.07,.16,.22)*wet*exp(-.2*lamp-.39*abs(x-7.));
    float dash=stripe(mod(p.y+4.75,9.5)-4.75,1.9,az);
    float edge=stripe(x-7.2,.095,aa);
    float line=stripe(x-3.65,.085,aa)*dash;
    c+=(1.-junction)*(vec3(.19,.28,.31)*(line+edge)+vec3(.45,.19,.026)*stripe(x-.22,.075,aa));
    // Four pedestrian crossings, stop bars and a recessed junction grid.
    if(deck<.5){
      float bars=stripe(z-11.8,1.35,az)*stripe(mod(x+.6,1.2)-.6,.33,aa)*step(x,7.);
      float stop=stripe(z-14.4,.15,az)*step(x,7.);
      c+=vec3(.24,.34,.38)*(bars+stop);
      c+=junction*(vec3(.026,.06,.085)+vec3(.42,.17,.025)*stripe(max(x,z)-8.8,.12,max(aa,az)));
      c+=wet*vec3(.045,.15,.22)*exp(-.25*abs(z-12.));
    }
    c*=.115;
    float farLight=smoothstep(100.,520.,vDistance);
    c+=footprints(p,road,wet,farLight);
    if(junction>0.){
      c+=footprints(vec2(-p.y,p.x),vec4(vCross,0.,1.,0.),wet,farLight)*junction;
    }
    // Scatter the red or green stoplight across a narrow patch of asphalt.
    if(deck<.5){
      float go=step(0.,cos(worldTime*6.2831853/12.)*(1.-2.*road.z));
      vec3 signal=mix(vec3(.24,.001,.002),vec3(.001,.12,.063),go);
      c+=wet*signal*exp(-abs(x-8.8)*.83-abs(z-14.)*.34)*step(p.x*p.y,0.);
    }
    return c;
  }
`;

export function roadMaterial(clock: { readonly value: number }, cars = false) {
  const material = new MeshBasicMaterial({
    polygonOffset: !cars,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  material.customProgramCacheKey = () => (cars ? 'road-cars-2' : 'road-deck-2');
  material.onBeforeCompile = (shader) => {
    shader.uniforms.worldTime = clock;
    Object.assign(shader.uniforms, signLightUniforms);
    shader.vertexShader =
      flow +
      `
      attribute vec4 instanceData;
      attribute vec4 instancePrev;
      attribute vec3 part;
      flat varying vec3 vPart;
      flat varying vec4 vRoad;
      varying vec2 vLocal;
      varying float vDistance;
      flat varying float vCross;
      varying float vHeight;
      varying vec3 vSignP;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vPart=part;
      vCross=instancePrev.x;
      vDistance=length((modelViewMatrix * instanceMatrix * vec4(position,1.)).xyz);
      vRoad=instanceData;
      vLocal=position.xz;
      vHeight=position.y;
      vSignP=(modelMatrix * instanceMatrix * vec4(position,1.)).xyz;
      ${
        cars
          ? `
        float lane=part.y;
        float center=wrapRoad(wave(lane,instanceData)+part.z*spacing(instanceData.y)+variation(part.z,lane,instanceData));
        transformed.z=center*sign(lane)+position.z;
      `
          : ''
      }
    `,
      );
    shader.fragmentShader =
      flow +
      `
      flat varying vec3 vPart;
      flat varying vec4 vRoad;
      varying vec2 vLocal;
      varying float vDistance;
      flat varying float vCross;
      varying float vHeight;
      varying vec3 vSignP;
    ` +
      SIGN_LIGHT_GLSL +
      (cars ? '' : asphalt) +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        cars
          ? `
      vec3 paint=mix(vec3(.001,.002,.003),vec3(.013,.025,.038),fract(vPart.z*.32+vRoad.x+vPart.y*.21));
      if(vPart.x==1.) paint=vec3(.0007,.002,.004);
      float across=abs(vLocal.x-vPart.y);
      // roof panel on the cabin top (it rises to 1.40)
      if(vPart.x==1. && vHeight>1.395)
        paint=mix(vec3(.001,.002,.003),vec3(.013,.025,.038),fract(vPart.z*.32+vRoad.x+vPart.y*.21));
      if(vPart.x<1.5){
        float band=smoothstep(.68,.74,abs(vLocal.x-vPart.y));
        paint*=1.-.72*band;
        paint+=vec3(.001,.004,.006)*pow(abs(sin(vLocal.y*1.6)),9.);
      }
      // lamps on the body's end faces (|z| = 2.2); the geometry of
      // westbound and southbound lanes is turned, so its front is -z
      // Box-filtered over the pixel footprint, so a distant lamp gives its
      // share of the pixel instead of all or nothing (which flickered as
      // rows of cars moved across pixels).
      if(vPart.x==0. && abs(vLocal.y)>2.19){
        bool ahead=vLocal.y*vPart.y>0.;
        float fx=max(fwidth(across),1e-4);
        float fy=max(fwidth(vHeight),1e-4);
        float h=ahead?.25:.31;
        float lx=clamp((min(h,across-.61+fx*.5)-max(-h,across-.61-fx*.5))/fx,0.,1.);
        float ly=clamp((min(.135,vHeight-.71+fy*.5)-max(-.135,vHeight-.71-fy*.5))/fy,0.,1.);
        paint=mix(paint,(ahead?vec3(.54,.91,1.23):vec3(1.6,.001,.0005)),lx*ly);
      }
      diffuseColor.rgb=paint;
    `
          : `
      vec3 paint=vec3(.0015,.003,.006);
      if(vPart.x==0.) paint=pavement(vLocal,vRoad)+signLight(vSignP,vec3(0.,1.,0.),0.)*${ROAD_SPILL};
      if(vPart.x==2.) paint=vec3(.012,.097,.18);
      if(vPart.x==3.) paint=vec3(.65,.069,.004);
      if(vPart.x==4.) paint=vec3(.68,1.3,1.65);
      if(vPart.x==5.){
        float green=step(0.,cos(worldTime*6.2831853/12.)*vPart.y);
        paint=mix(vec3(1.8,.008,.003),vec3(.004,1.1,.56),green);
      }
      diffuseColor.rgb=paint;
    `,
      );
  };
  return material;
}
