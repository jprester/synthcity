import { STREET_GLSL } from './sidewalk.ts';
import { MeshBasicMaterial, MeshStandardMaterial, type Texture } from 'three';
import { CELL_SIZE } from '../generation/world.ts';
import { GROUND_KINDS, groundKind, LONG, type GroundKind } from '../generation/groundTraffic.ts';
import { band, CAR_BANDS, SHOW_GLSL } from './fade.ts';
import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';

// how strongly the wet asphalt takes the signs' light
const ROAD_SPILL = 0.16;

// A value per kind of vehicle, as a chain of comparisons: an array in a shader
// is slow on Metal.
const float = (v: number) => v.toFixed(4);
const perKind = (value: (k: GroundKind) => string) =>
  GROUND_KINDS.slice(0, -1).reduceRight(
    (rest, k, i) => `kind<${i + 1}?${value(k)}:${rest}`,
    value(GROUND_KINDS[GROUND_KINDS.length - 1]),
  );
// which kind a hash of 0 to 1 stands for, by the shares of the traffic
const shares = (() => {
  let [street, express] = [0, 0];
  return GROUND_KINDS.slice(0, -1).map((k) => {
    street += k.street;
    express += k.express;
    return `mix(${float(street)},${float(express)},express)`;
  });
})();
const is = (name: string) => `kind==${groundKind(name)}`;

// How much of the full model, the simple one and the plain shape of a car shows
// (fade.ts); at: its middle, on its road segment.
export const CAR_FADE_GLSL = `
  vec3 carFades(vec3 at){
    float away=distance(cameraPosition,(modelMatrix*instanceMatrix*vec4(at,1.)).xyz);
    return vec3(${CAR_BANDS.map((b) => band(b, 'away')).join(',')});
  }
`;

// Each segment shares its motion parameters with its wet light footprints.
// x = longitudinal phase, y = elevated, z = eastbound axis, w = local tint.
export const ROAD_FLOW = `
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
  struct Car { float present; int kind; float len; float side; float drift; float brake; float paint; float head; };
  Car carAt(float id,float slot,float lane,vec4 road){
    Car c;
    float express=road.y;
    // busier and quieter lines
    carSlot=0.;
    float busy=mix(mix(.55,.95,carHash(0.,0.,road.x,9.)),mix(.72,.94,carHash(0.,1.,road.x,9.)),express);
    carSlot=slot;
    c.present=step(carHash(id,lane,road.x,1.),busy);
    float k=carHash(id,lane,road.x,2.);
    int kind=${shares.reduceRight((rest, share, i) => `k<${share}?${i}:${rest}`, String(GROUND_KINDS.length - 1))};
    bool heavy=${GROUND_KINDS.flatMap((k) => (k.length > LONG ? [is(k.name)] : [])).join('||')};
    if(heavy&&mod(slot,2.)>.5){ heavy=false; kind=${groundKind('sedan')}; }
    c.kind=kind;
    c.len=${perKind((k) => float(k.length / 4.4))};
    c.side=(carHash(id,lane,road.x,3.)-.5)*.36;
    // each car slowly gains on and drops back in its platoon; its brake
    // lights come on as it slows
    float w=.22+.3*carHash(id,lane,road.x,4.);
    float phase=worldTime*w+6.2831853*carHash(id,lane,road.x,5.);
    c.drift=mix(.9,2.4,express)*(heavy?.2:1.)*sin(phase);
    c.brake=smoothstep(.6,.9,sin(phase));
    c.paint=carHash(id,lane,road.x,6.);
    c.head=carHash(id,lane,road.x,7.);
    return c;
  }
  // The paint of a vehicle's body and of its second part (roof, container,
  // stripe), as albedo; t: the car's own 0 to 1.
  vec3 bodyPaint(int kind,float t){
    if(${is('cab')}) return t<.55?vec3(.5,.29,.018):t<.8?vec3(.025,.19,.1):t<.92?vec3(.4,.4,.39):vec3(.02,.022,.028);
    if(${is('patrol')}) return vec3(.018,.021,.034);
    if(${is('bus')}) return t<.4?vec3(.34,.34,.32):t<.7?vec3(.03,.15,.16):vec3(.26,.045,.025);
    if(${is('courier')}) return t<.6?vec3(.42,.42,.4):t<.8?vec3(.4,.2,.02):vec3(.03,.13,.17);
    return t<.22?vec3(.014,.016,.021):t<.4?vec3(.05,.056,.066):t<.54?vec3(.19,.2,.215)
      :t<.64?vec3(.4,.4,.385):t<.73?vec3(.21,.016,.016):t<.81?vec3(.018,.04,.13)
      :t<.87?vec3(.015,.12,.11):t<.92?vec3(.3,.09,.018):t<.96?vec3(.085,.022,.13):vec3(.4,.26,.02);
  }
  vec3 secondPaint(int kind,float t){
    float u=fract(t*17.31);
    if(${is('truck')}||${is('hauler')}) return u<.3?vec3(.26,.265,.26):u<.45?vec3(.05,.1,.17):u<.6?vec3(.22,.06,.03)
      :u<.75?vec3(.05,.13,.1):u<.88?vec3(.28,.17,.035):vec3(.09,.095,.105);
    if(${is('bus')}) return t<.4?vec3(.02,.16,.2):vec3(.3,.3,.28);
    if(${is('courier')}) return bodyPaint(kind,t)*.55;
    if(${is('cab')}) return t<.8?vec3(.03,.032,.036):vec3(.4,.03,.02);
    return u<.6?vec3(.016,.018,.022):vec3(.38,.38,.37);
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
    if(deck<.5) {
      float detail=1.-smoothstep(.045,.38,max(aa,az));
      grain=mix(.5,streetNoise(p*vec2(5.,2.))*.55+grit(floor(p*68.))*.45,detail);
    }
    float ripple=sin(p.x*3.+sin(p.y*1.6)+sin(p.y*11.)*.38);
    float wet=(.5+.85*grain+.32*ripple);
    vec3 light=mix(vec3(.018,.075,.12),vec3(.18,.024,.064),smoothstep(.55,.95,road.w));
    vec3 c=vec3(.004,.008,.013)*wet;
    // Broken vertical streaks of facade light and regularly spaced lamps.
    float lamp=abs(z-38.);
    c+=light*wet*(.12+.55*pow(x/10.,3.))*(.6+.4*ripple);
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

// cars: for the plain shapes of the cars far off, instead of the asphalt. They
// are lit as the models are (vehicles.ts), or a car would change its colour as
// it comes near and turns into its model.
export function roadMaterial(
  clock: { readonly value: number },
  cars: boolean,
  streetSeed: number,
  environment: Texture | null = null,
) {
  const material = cars
    ? new MeshStandardMaterial({ envMap: environment, envMapIntensity: 1.15, metalness: 0.4 })
    : new MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  material.customProgramCacheKey = () => (cars ? 'road-cars-6' : 'road-deck-4');
  material.onBeforeCompile = (shader) => {
    if (!cars) shader.uniforms.streetSeed = { value: streetSeed };
    shader.uniforms.worldTime = clock;
    Object.assign(shader.uniforms, signLightUniforms);
    shader.vertexShader =
      ROAD_FLOW +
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
      (cars ? 'flat varying vec2 vShow;\nflat varying float vUp;' + CAR_FADE_GLSL : '') +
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
        // the two boxes take the outline of the car's kind
        int kind=car.kind;
        vec4 cabin=${perKind((k) => `vec4(${k.cabin.map(float).join(',')})`)};
        vec3 size=${perKind((k) => `vec3(${float(k.width)},${float(k.height)},${float(k.belt)})`)};
        float half_=2.2*car.len, turn=sign(lane);
        vec3 p=vec3((position.x-lane)*size.x/1.94,position.y,position.z*turn);
        if(part.x<.5) p=vec3(p.x,p.y>.5?size.z:.16,sign(p.z)*half_);
        else {
          bool high=p.y>1.1, front=p.z>-.24;
          p.y=high?size.y:size.z-.02;
          p.z=half_*(high?(front?cabin.z:cabin.w):(front?cabin.x:cabin.y));
          p.x*=size.y>2.?1.12:1.;
        }
        transformed=vec3(lane+p.x+car.side,p.y,(center+car.drift+p.z)*turn)*car.present;
        vSignP=(modelMatrix * instanceMatrix * vec4(transformed,1.)).xyz;
        vCar=vec4(car.brake,car.head,car.paint,float(kind));
        vec3 fades=carFades(vec3(lane+car.side,0.,(center+car.drift)*turn));
        vShow=fades.yz;
        vUp=normal.y*.5+.5;
        if(vShow.y<=vShow.x) transformed=vec3(0.);
      `
          : ''
      }
    `,
      );
    shader.fragmentShader =
      ROAD_FLOW +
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
      (cars ? SHOW_GLSL + 'flat varying float vUp;\nvec3 carGlow;\n' : STREET_GLSL + asphalt) +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        cars
          ? `
      if(hidden()) discard;
      int kind=int(vCar.w+.5);
      vec3 body=bodyPaint(kind,vCar.z);
      vec3 paint=body;
      carGlow=vec3(0.);
      bool boxy=${is('van')}||${is('courier')};
      bool cargo=${is('truck')}||${is('hauler')};
      if(vPart.x==1.&&!boxy) paint=cargo?secondPaint(kind,vCar.z):vHeight>1.395?body:vec3(.008,.011,.014);
      // a bus's rows of lit windows
      if(vPart.x==1.&&${is('bus')}) carGlow=vec3(.06,.04,.02)*step(.72,abs(vLocal.x-vPart.y))*step(.95,vHeight)*step(vHeight,1.3)*step(.12,fract(vLocal.y*2.6));
      float across=abs(vLocal.x-vPart.y);
      // lamps on the body's end faces (|z| = 2.2); the geometry of
      // westbound and southbound lanes is turned, so its front is -z
      // Box-filtered over the pixel footprint, so a distant lamp gives its
      // share of the pixel instead of all or nothing (which flickered as
      // rows of cars moved across pixels).
      if(vPart.x==0. && abs(vLocal.y)>2.19){
        bool ahead=vLocal.y*vPart.y>0.;
        float fx=max(fwidth(across),1e-4);
        float fy=max(fwidth(vHeight),1e-4);
        float h=ahead?.17:.2;
        float lx=clamp((min(h,across-.61+fx*.5)-max(-h,across-.61-fx*.5))/fx,0.,1.);
        float ly=clamp((min(.09,vHeight-.71+fy*.5)-max(-.09,vHeight-.71-fy*.5))/fy,0.,1.);
        carGlow=(ahead?headLamp(vCar.y)*1.25:tailLamp(vCar.x)*1.15)*lx*ly;
        paint*=1.-lx*ly;
      }
      // the flat tops would catch far more light than a model's sloped panels
      // and glass: these values make both equally bright, measured
      paint*=vUp>.9?.5:.9;
      diffuseColor.rgb=paint;
    `
          : `
      vec3 paint=vec3(.0015,.003,.006);
      if(vPart.x==0.) paint=pavement(vLocal,vRoad)+signLight(vSignP,vec3(0.,1.,0.),0.)*${ROAD_SPILL};
      if(vPart.x==2.) paint=vec3(.012,.097,.18);
      if(vPart.x==3.) paint=vec3(.65,.069,.004);
      if(vPart.x==4.) paint=fixture(vSignP.xz,vRoad.z>.5)*3.2;
      if(vPart.x==5.){
        float green=step(0.,cos(worldTime*6.2831853/12.)*vPart.y);
        paint=mix(vec3(1.8,.008,.003),vec3(.004,1.1,.56),green);
      }
      diffuseColor.rgb=paint;
    `,
      );
    if (cars)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vUp>.9?.6:.3;')
        .replace(
          '#include <emissivemap_fragment>',
          `totalEmissiveRadiance+=carGlow+diffuseColor.rgb*(signLight(vSignP,vec3(0.),0.)*1.6
          +mix(vec3(.02,.032,.042),vec3(.06,.09,.11),vUp*vUp));`,
        );
  };
  return material;
}
