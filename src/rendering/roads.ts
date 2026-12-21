import { STREET_GLSL } from './sidewalk.ts';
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
  // Ground lanes keep the 12 second signal cycle; on the expressway the
  // outer lanes run slower than the inner ones.
  float laneSpeed(float lane,vec4 road){
    return mix(span/12.,(23.+4.*sign(lane))*(abs(lane)>3.5?.86:1.),road.y);
  }
  // how far the lane has travelled (unwrapped)
  float travel(float lane,vec4 road){
    float stagger = (abs(lane) > 3.5 ? 2.5 : -2.5) * sign(lane);
    return worldTime*laneSpeed(lane,road)+road.x+stagger*(1.+road.y);
  }
  float wave(float lane,vec4 road){ return wrapRoad(travel(lane,road)); }
  float variation(float slot,float lane,vec4 road){
    float id=mod(slot+4.,8.);
    return (fract(road.x*.23+id*id*.139+lane*.32)-.5)*mix(2.4,6.,road.y);
  }
  float spacing(float elevated){return mix(11.,span/8.,elevated);}

  // Every car has an id that it keeps as it drives from segment to segment:
  // a slot moves the same on every segment of a line, so the id is the
  // segment (counted along the lane) less the slot's wraps. The car's look
  // and its own motion come from it.
  float carSlot; // the car mesh's slot: with the id, it names one car
  float carHash(float id,float lane,float line,float salt){
    vec3 p=fract(vec3(id*.1031+carSlot*.3713,lane*.1173+line*.0127,salt*.0973+.37));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float carId(float segment,float lane,float s,float travelled){
    return segment*sign(lane)+floor((s-travelled)/span+.5);
  }
  struct Car { float present; float len; float tall; float side; float drift; float brake; float paint; float head; };
  Car carAt(float id,float slot,float lane,vec4 road){
    Car c;
    float express=road.y;
    // busier and quieter lines
    carSlot=0.;
    float busy=mix(mix(.55,.95,carHash(0.,0.,road.x,9.)),mix(.72,.94,carHash(0.,1.,road.x,9.)),express);
    carSlot=slot;
    c.present=step(carHash(id,lane,road.x,1.),busy);
    // compacts, sedans, vans and (mostly on the expressway) trucks
    float k=carHash(id,lane,road.x,2.);
    c.len=1.; c.tall=1.;
    if(k<mix(.15,.10,express)){ c.len=.86; c.tall=.95; }
    else if(k>mix(.95,.85,express)){ c.len=1.45; c.tall=1.5; }
    else if(k>mix(.80,.65,express)){ c.len=1.22; c.tall=1.3; }
    c.side=(carHash(id,lane,road.x,3.)-.5)*.36;
    // each car slowly gains on and drops back in its platoon; its brake
    // lights come on as it slows
    float w=.22+.3*carHash(id,lane,road.x,4.);
    float phase=worldTime*w+6.2831853*carHash(id,lane,road.x,5.);
    c.drift=mix(.9,2.4,express)*sin(phase);
    c.brake=smoothstep(.6,.9,sin(phase));
    c.paint=carHash(id,lane,road.x,6.);
    c.head=carHash(id,lane,road.x,7.);
    return c;
  }
  // Warm headlights: yellow halogen and warm white, as in night streets
  // seen from above; tail lights small and red, brighter when braking.
  vec3 headLamp(float head){ return head<.55?vec3(1.,.72,.36):vec3(1.,.86,.64); }
  vec3 tailLamp(float brake){ return vec3(1.,.001,.0005)*mix(.8,1.9,brake); }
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
  vec3 footprints(vec2 p,vec4 road,float wet,float farLight,float segment){
    float x=abs(p.x),deck=road.y;
    // Nearest car in this lane, with a gap between ground platoons.
    float lane=(p.x<0.?-1.:1.)*(x<3.65?1.9:5.4);
    float s=p.y*sign(lane);
    float travelled=travel(lane,road);
    float dz=wrapRoad(s-travelled);
    float pitch=spacing(deck);
    float slot=floor(dz/pitch+.5);
    if(deck<.5) slot=clamp(slot,-2.,2.);
    // the expressway's slot 4 is its car mesh's slot -4
    float label=deck<.5?slot:mod(slot+4.,8.)-4.;
    float vary=variation(slot,lane,road);
    dz-=slot*pitch+vary;
    Car car=carAt(carId(segment,lane,s-dz,travelled+label*pitch+vary),label,lane,road);
    dz-=car.drift;
    float dx=x-abs(lane+car.side);
    float front=step(0.,dz);
    vec3 lampColor=mix(vec3(1.,.008,.002)*mix(.8,1.9,car.brake),headLamp(car.head)*.3,front);
    float d=abs(dz)-2.15*car.len;
    float spread= .78+.065*max(0.,d);
    float pool=exp(-dx*dx/(spread*spread)-abs(d)*mix(.48,.30,front));
    float core=exp(-4.*dx*dx-2.*abs(d));
    // Above the rooftops the bulbs are subpixel. Widen their pools
    // gradually so moving red and white streams still read at a distance.
    float river=exp(-.30*dx*dx-.20*abs(d));
    return lampColor*(wet*(.07*pool+.2*core)+farLight*.2*river)*car.present;
  }
  vec3 pavement(vec2 p,vec4 road){
    float x=abs(p.x), z=abs(p.y);
    float deck=road.y;
    float aa=clamp(fwidth(p.x)*.55,.025,.75);
    float az=clamp(fwidth(p.y)*.55,.025,.8);
    float junction=(1.-deck)*(1.-smoothstep(9.8,10.2,z));
    if(road.z>.5 && deck<.5 && z<10.) discard;
    float grain=mix(grit(floor(p*vec2(13.,4.))),.5,smoothstep(.04,.5,aa));
    #ifdef CITY_CURBS
    if(deck<.5) {
      float detail=1.-smoothstep(.045,.38,max(aa,az));
      grain=mix(.5,streetNoise(p*vec2(5.,2.))*.55+grit(floor(p*68.))*.45,detail);
    }
    #endif
    float ripple=sin(p.x*3.+sin(p.y*1.6)+sin(p.y*11.)*.38);
    float wet=(.5+.85*grain+.32*ripple);
    vec3 light=mix(vec3(.018,.075,.12),vec3(.18,.024,.064),smoothstep(.55,.95,road.w));
    vec3 c=vec3(.004,.008,.013)*wet;
    // Broken vertical streaks of facade light and regularly spaced lamps.
    float lamp=abs(z-38.);
    c+=light*wet*(.12+.55*pow(x/10.,3.))*(.6+.4*ripple);
    #ifdef CITY_CURBS
    if(deck<.5) {
      vec3 bulb=fixture(vSignP.xz,road.z>.5);
      c+=bulb*(.55+.65*wet)*.54*exp(-.025*(x-8.2)*(x-8.2)-.011*lamp*lamp);
      // Slotted storm drains in a darker gutter, broken amber kerb marks.
      float gutter=smoothstep(9.22-aa,9.24+aa,x)*smoothstep(10.,10.4,z);
      float grate=stripe(x-9.69,.235,aa)*stripe(mod(z+8.,19.)-9.5,.57,az);
      float slot=mix(.5,stripe(mod(p.y+.052,.104)-.052,.032,min(.05,az)),1.-smoothstep(.025,.065,az));
      c*=1.-.39*gutter;
      c+=vec3(.08,.11,.13)*stripe(x-9.24,.019,aa)*gutter;
      c=mix(c,vec3(.12,.15,.17)*(.18+.64*wet)*(1.-.91*slot),grate*gutter);
      float paint=stripe(x-8.94,.054,aa)*stripe(mod(z+1.,3.)-1.5,.73,az)*smoothstep(14.,15.,z);
      c+=paint*vec3(.57,.30,.045)*(.4+.6*grain);
    } else
    #endif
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
    c+=footprints(p,road,wet,farLight,vSegment.x);
    if(junction>0.){
      c+=footprints(vec2(-p.y,p.x),vec4(vCross,0.,1.,0.),wet,farLight,vSegment.y)*junction;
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

export function roadMaterial(clock: { readonly value: number }, cars = false, streetSeed?: number) {
  const material = new MeshBasicMaterial({
    polygonOffset: !cars,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  if (streetSeed !== undefined) material.defines = { CITY_CURBS: 1 };
  material.customProgramCacheKey = () => (cars ? 'road-cars-3' : 'road-deck-3');
  material.onBeforeCompile = (shader) => {
    if (streetSeed !== undefined) shader.uniforms.streetSeed = { value: streetSeed };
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
      flat varying vec2 vSegment;
      flat varying vec4 vCar;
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
      // the segment's index along its line, and along the crossing (x) line
      vec3 origin=instanceMatrix[3].xyz;
      vSegment=floor(vec2(instanceData.z>.5?origin.x:origin.z,origin.x)/span+.5);
      ${
        cars
          ? `
        float lane=part.y;
        float travelled=travel(lane,instanceData)+part.z*spacing(instanceData.y)+variation(part.z,lane,instanceData);
        float center=wrapRoad(travelled);
        Car car=carAt(carId(vSegment.x,lane,center,travelled),part.z,lane,instanceData);
        // the body and cabin scale about the car's own centre
        transformed=vec3(lane+(position.x-lane)*mix(1.,1.08,step(1.4,car.len))+car.side,
          position.y*car.tall,(center+car.drift)*sign(lane)+position.z*car.len)*car.present;
        vSignP=(modelMatrix * instanceMatrix * vec4(transformed,1.)).xyz;
        vCar=vec4(car.brake,car.head,car.paint,car.len);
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
      flat varying vec2 vSegment;
      flat varying vec4 vCar;
    ` +
      SIGN_LIGHT_GLSL +
      (streetSeed !== undefined ? STREET_GLSL : '') +
      (cars ? '' : asphalt) +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        cars
          ? `
      // body paint: mostly black, graphite and silver, some white, red,
      // navy, teal and the odd cab yellow (cabs are cars, not vans or trucks)
      float t=vCar.w>1.1?min(vCar.z,.96):vCar.z;
      vec3 body=t<.30?vec3(.0015,.0022,.003):t<.50?vec3(.007,.009,.012):t<.66?vec3(.013,.016,.019)
        :t<.76?vec3(.024,.025,.028):t<.84?vec3(.026,.003,.004):t<.92?vec3(.003,.008,.022)
        :t<.97?vec3(.003,.02,.022):vec3(.032,.021,.002);
      // the signs' light on the paint
      body+=body*signLight(vSignP,vec3(0.,1.,0.),0.)*8.;
      vec3 paint=body;
      if(vPart.x==1.) paint=vec3(.0007,.002,.004);
      float across=abs(vLocal.x-vPart.y);
      // roof panel on the cabin top (it rises to 1.40)
      if(vPart.x==1. && vHeight>1.395) paint=body;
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
        vec3 head=headLamp(vCar.y)*.85;
        vec3 tail=tailLamp(vCar.x);
        paint=mix(paint,ahead?head:tail,lx*ly);
      }
      diffuseColor.rgb=paint;
    `
          : `
      vec3 paint=vec3(.0015,.003,.006);
      if(vPart.x==0.) paint=pavement(vLocal,vRoad)+signLight(vSignP,vec3(0.,1.,0.),0.)*${ROAD_SPILL};
      if(vPart.x==2.) paint=vec3(.012,.097,.18);
      if(vPart.x==3.) paint=vec3(.65,.069,.004);
      if(vPart.x==4.) paint=vec3(.68,1.3,1.65);
      #ifdef CITY_CURBS
      if(vPart.x==4.) paint=fixture(vSignP.xz,vRoad.z>.5)*3.2;
      #endif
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
