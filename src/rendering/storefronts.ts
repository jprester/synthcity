import {
  LatheGeometry,
  Vector2,
  BoxGeometry,
  Float32BufferAttribute,
  MeshBasicMaterial,
  PlaneGeometry,
  type BufferGeometry,
  type Texture,
} from 'three';
import { band, LARGE_BAND, SHOW_GLSL, SMALL_BAND } from './fade.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// added to a part's id when only the near version has it
const NEAR_ONLY = 10;

// Shared shop cassette. X,Y in fractions of the lease, Z in metres out
// from the original glass. Keep the entrance back from the display frames.
export function shopGeometry(near: boolean) {
  const parts: BufferGeometry[] = [];
  let extra = false;
  function part(geometry: BufferGeometry, id: number) {
    geometry.setAttribute(
      'finish',
      new Float32BufferAttribute(
        new Float32Array(geometry.getAttribute('position').count).fill(extra ? id + NEAR_ONLY : id),
        1,
      ),
    );
    parts.push(geometry);
  }
  function box(id: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    part(new BoxGeometry(w, h, d).translate(x, y, z), id);
  }
  part(new PlaneGeometry(1, 1).translate(0, 0.5, 0.075), 0);
  box(1, 0, 0.91, 0.19, 1, 0.18, 0.28);
  box(2, 0, 0.818, 0.23, 0.96, 0.012, 0.08);
  part(new PlaneGeometry(0.24, 0.15).translate(0, 0.913, 0.343), 3);
  if (near) {
    extra = true;
    // Deep reveals, a recessed entrance with its own transom and pull,
    // raised display plinth, and narrow metal caps on the jambs.
    for (const x of [-0.48, -0.265, 0.48]) box(1, x, 0.41, 0.162, 0.04, 0.82, 0.22);
    for (const x of [-0.454, -0.239, 0.454]) box(4, x, 0.41, 0.245, 0.01, 0.82, 0.06);
    box(1, 0.105, 0.055, 0.17, 0.7, 0.11, 0.21);
    box(4, 0.105, 0.112, 0.235, 0.7, 0.014, 0.1);
    box(4, 0.105, 0.46, 0.156, 0.009, 0.7, 0.105);
    box(4, -0.37, 0.732, 0.128, 0.18, 0.024, 0.08);
    box(4, -0.302, 0.365, 0.155, 0.009, 0.21, 0.05);
    box(4, -0.37, 0.014, 0.13, 0.18, 0.028, 0.12);
    box(4, 0, 0.995, 0.32, 1, 0.01, 0.08);
    box(5, -0.48, 0.46, 0.286, 0.018, 0.036, 0.035);
    // The door light hangs from a short iron bracket on food and bar fronts.
    box(6, -0.26, 0.925, 0.48, 0.012, 0.014, 0.61);
    box(6, -0.26, 0.854, 0.735, 0.005, 0.14, 0.026);
    const profile = [
      [0, -0.124],
      [0.1, -0.124],
      [0.1, -0.1],
      [0.17, -0.078],
      [0.19, 0],
      [0.17, 0.078],
      [0.1, 0.1],
      [0.1, 0.124],
      [0, 0.124],
    ];
    part(
      new LatheGeometry(
        profile.map(([r, y]) => new Vector2(r, y)),
        12,
      )
        .scale(0.125, 1, 1)
        .translate(-0.26, 0.662, 0.735),
      7,
    );
    // Shopkeepers' hours / payment decals inside the door.
    box(8, -0.4, 0.51, 0.094, 0.038, 0.106, 0.014);
    box(4, -0.302, 0.277, 0.112, 0.008, 0.015, 0.075);
    box(4, -0.302, 0.451, 0.112, 0.008, 0.015, 0.075);
  }
  const mesh = mergeGeometries(parts);
  mesh.name = near ? 'shop:near' : 'shop:far';
  mesh.computeBoundingSphere();
  return mesh;
}

const varyings = `
 varying vec2 shopUV;
 varying vec3 shopRay;
 varying vec3 shopNormal;
 varying vec3 shopWorld;
 flat varying float shopPart;
 flat varying vec4 lease;
 flat varying vec4 fascia;
 flat varying vec4 trim;
`;

const paint = /* glsl */ `
 uniform sampler2D rooms, lettering, skyline;
 vec3 shopPaint(){
   float cell=lease.x, power=lease.y, seed=lease.z;
   vec2 uv=shopUV;
   vec3 tint=trim.rgb;
   float open=step(.01,power);
   vec3 steel=mix(vec3(.015,.021,.027),vec3(.075,.042,.024),step(.58,seed));
   float shade=.48+.52*max(dot(shopNormal,normalize(vec3(-.25,.8,.55))),0.);
   if(shopPart==7.){
     float paper=smoothstep(.12,.17,uv.y)*(1.-smoothstep(.83,.88,uv.y));
     float ribs=.85+.15*cos(uv.y*117.);
     float glow=.34+.66*pow(max(0.,dot(shopNormal,normalize(cameraPosition-shopWorld))),2.);
     return mix(steel*.24,vec3(1.,.092,.014)*ribs*glow*power,paper);
   }
   if(shopPart==8.){
     float lines=step(.51,fract(uv.y*10.))*step(.15,uv.x)*step(uv.x,.85);
     return mix(vec3(.026,.039,.043),tint*.45,step(.76,uv.y)+.4*lines);
   }
   if(shopPart==0.){
     // The room is behind the glass. Constrain the ray offset at oblique
     // angles and darken the returns instead of stretching edge texels.
     vec2 ray=shopRay.xy/max(shopRay.z,.15);
     vec2 offset=ray/(1.+abs(ray)*.48)*vec2(.085,.115);
     vec2 windowUV=vec2(uv.x,uv.y/.82);
     // Single bays crop the centre of the wider room rather than squeezing it.
     float span=clamp(lease.w/(trim.w*1.95),.54,.9);
     vec2 q=(windowUV-.5)*vec2(span,.96)+.5-offset;
     float wall=smoothstep(-.075,.022,min(min(q.x,q.y),min(1.-q.x,1.-q.y)));
     if(seed<.5)q.x=1.-q.x;
     vec2 base=vec2(mod(cell,2.),3.-floor(cell*.5));
     vec2 coord=(base+clamp(q,vec2(.016,.03),vec2(.984,.97)))*vec2(.5,.25);
     // Keep the sample footprint inside one photograph at distance.
     vec3 inside=textureLod(rooms,coord,clamp(log2(max(length(fwidth(coord))*886.,1.)),0.,3.)).rgb;
     vec3 room=inside*wall*power*.245;
     float fresnel=pow(1.-clamp(normalize(shopRay).z,0.,1.),3.);
     vec3 R=normalize(reflect(shopWorld-cameraPosition,shopNormal));
     vec2 sky=vec2(atan(R.z,R.x)*.15915494+.5,asin(clamp(R.y,-1.,1.))*.31831+.5);
     vec3 glass=texture2D(skyline,sky).rgb*(.018+.205*fresnel)+vec3(.003,.007,.012)*(.55+fresnel);
     float edge=min(uv.x,1.-uv.x);
     room*=smoothstep(0.,.07,edge)*(.62+.38*smoothstep(.0,.11,uv.y));
     // Frosted safety stripe across the entry, and light from the soffit.
     if(uv.x<.265 && abs(uv.y-.415)<.006) glass+=vec3(.055);
     room+=tint*.04*power*exp(-19.*abs(uv.y-.815));
     float slat=.5+.5*cos(uv.y*trim.w*84.);
     float contrast=1.-smoothstep(.01,.04,fwidth(uv.y));
     vec3 shutter=steel*(.48+.38*(slat-.5)*contrast);
     return mix(shutter,room+glass,open);
   }
   if(shopPart==2.)return tint*power*.43;
   if(shopPart==5.)return mix(vec3(.42,.01,.004),vec3(.03,.41,.22),open);
   if(shopPart==3. && fascia.z>fascia.x){
     vec3 text=texture2D(lettering,mix(fascia.xy,fascia.zw,uv)).rgb;
     return text*.55*power+vec3(.004);
   }
   float metal=shopPart==4.?1.:0.;
   if(cell==0. || cell==2.)steel=vec3(.057,.023,.013);
   if(cell==1. || cell==4.)steel=vec3(.036,.054,.064);
   if(cell==6.)steel=vec3(.021,.014,.04);
   float ribs=(.5+.5*cos(uv.x*lease.w*97.))*(1.-smoothstep(.004,.02,fwidth(uv.x)));
   return shade*(steel*(.57+.32*ribs)+metal*vec3(.027,.036,.048))+
       tint*power*(.004+.012*metal);
 }
`;

export function shopMaterial(rooms: Texture, lettering: Texture, skyline: Texture) {
  const detailScale = { value: 1 };
  const m = new MeshBasicMaterial();
  m.customProgramCacheKey = () => 'storefront-2';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uDetailScale: detailScale,
      rooms: { value: rooms },
      lettering: { value: lettering },
      skyline: { value: skyline },
    });
    shader.vertexShader =
      varyings +
      `
     attribute vec4 instanceData,instancePrev,instanceAnim;
     attribute float finish;
     uniform float uDetailScale;
     flat varying vec2 vShow;
   ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
     #include <begin_vertex>
     mat4 pose=modelMatrix*instanceMatrix;
     float part=mod(finish,${NEAR_ONLY}.);
     // Collapse the bracket and lantern for tenants without paper lamps.
     if(part==6.||part==7.){
       if((instanceData.x!=0. && instanceData.x!=2.)||instanceData.y==0.) transformed=vec3(0.,.9,.12);
       else if(part==7.) transformed.x=(position.x+.26)*8./instanceData.w-.26;
     }
     float away=distance(cameraPosition,pose[3].xyz)/uDetailScale;
     vShow=vec2(0.,finish>${NEAR_ONLY}.-.5?${band(SMALL_BAND, 'away')}:${band(LARGE_BAND, 'away')});
     if(vShow.y<=0.) transformed=vec3(0.);
     shopWorld=(pose*vec4(transformed,1.)).xyz;
     mat3 axes=mat3(normalize(pose[0].xyz),normalize(pose[1].xyz),normalize(pose[2].xyz));
     shopRay=(cameraPosition-shopWorld)*axes;
     shopNormal=axes*normal;
     shopUV=uv;
     shopPart=part;
     lease=instanceData;
     fascia=instancePrev;
     trim=instanceAnim;
   `,
      );
    shader.fragmentShader =
      varyings +
      SHOW_GLSL +
      paint +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        'if(hidden()) discard;\ndiffuseColor.rgb=shopPaint();',
      );
  };
  return Object.assign(m, { detailScale });
}
