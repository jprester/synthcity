import { MeshBasicMaterial, type Texture } from 'three';

const varyings = `
  flat varying float vFinish;
  flat varying float vStyle;
  flat varying vec3 vFace;
  flat varying vec3 vFacing;
  varying vec3 vSurface;
  varying vec3 vEye;
  varying vec3 vLocalEye;
  varying vec2 vRail;
`;

const surfaces = `
  uniform float worldTime;
  uniform sampler2D cladding, city;

  float cellLight(vec2 id){
    vec3 p=fract((id.xyx+vStyle*127.)*vec3(.1031,.103,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }

  // Filter subpixel brackets and tubing into the mean radiance of the strip.
  vec3 fixture(vec3 metal,vec3 tint){
    vec2 p=vRail;
    float section=floor(p.x/3.6);
    float variation=cellLight(vec2(section,17.));
    float seam=abs(fract(p.x/3.6)-.5)*3.6;
    float y=abs(p.y);
    float blur=clamp(fwidth(p.y),.015,.5);
    float aa=clamp(fwidth(p.x),.008,.24);
    float cover=smoothstep(1.63-aa,1.63+aa,seam);
    float gap=smoothstep(.71-blur,.81+blur,y);
    vec3 frame=metal*(1.4+3.*cover)+tint*.045*exp(-2.*y);
    float fastener=length(vec2(seam-1.715,(y-.57)*.34));
    frame+=vec3(.11,.14,.17)*(1.-smoothstep(.021,.036,fastener));
    float core=1.-smoothstep(.06-blur,.14+blur,abs(p.y+.09));
    float pilot=1.-smoothstep(.024-blur,.067+blur,abs(p.y-.52));
    float diffuser=.12+.26*exp(-abs(p.y+.09)*5.);
    float ribs=1.-.12*(1.-smoothstep(.08,.22,aa))*step(.78,fract(p.x*7.));
    vec3 lamp=tint*(diffuser+.68*pilot)+mix(tint,vec3(1.),.24)*core*1.65;
    vec3 tube=frame+lamp*(.74+.42*variation)*ribs*(1.-cover)*(1.-gap);
    return mix(tube,tint*.55,smoothstep(.35,1.35,fwidth(p.y)));
  }

  vec3 beacon(vec3 metal){
    float flash=.64+1.6*smoothstep(.72,1.,cos(worldTime*3.2+vStyle*48.));
    float r=length(vRail);
    float aa=clamp(fwidth(r),.018,.3);
    float lens=1.-smoothstep(.75-aa,.75+aa,r);
    float rim=1.-smoothstep(.015,.07,abs(r-.84));
    float prism=.82+.18*cos(vRail.y*39.)*(1.-smoothstep(.035,.12,aa));
    vec3 red=vec3(1.,.002,.001)*flash;
    vec3 light=red*(.12+1.4*lens*prism)+vec3(1.,.19,.08)*exp(-9.*r*r);
    return mix(light+metal+rim*vec3(.18,.04,.025),red,smoothstep(.16,.66,fwidth(r)));
  }

  // Intersect a ray inside each recessed opening with the back, sides,
  // floor and ceiling. All dimensions are local, so the room stays put
  // as the camera moves, the building rotates or instance slots change.
  vec3 interior(vec2 p,vec2 slope,vec2 id,float seed,vec3 tint,bool bridge,float pixel){
    vec2 extent=bridge?vec2(1.5,1.65):vec2(1.6,1.38);
    vec2 start=clamp(p,-1.,1.)*extent;
    vec2 travel=(extent-sign(slope)*start)/max(abs(slope),vec2(.0001));
    float depth=bridge?4.6:2.6+seed*1.7;
    float hit=min(depth,min(travel.x,travel.y));
    vec2 wall=(start+slope*hit)/extent;
    vec2 surface=wall;
    float light=.48;
    if(hit<depth){
      if(travel.x<travel.y){
        surface.x=hit/depth*2.-1.;
        light=.26+.26*seed;
      }else{
        surface.y=hit/depth*2.-1.;
        light=wall.y>0.?.72:.12;
        // Recessed ceiling luminaires, separated by dark support ribs.
        if(wall.y>0.){
          float strip=1.-smoothstep(.042,.095,abs(abs(wall.x)-.56));
          light+=strip*2.8*step(abs(surface.y),.82);
        }
      }
    }
    float joint=abs(fract(surface.x*2.+seed)-.5);
    light*=.6+.4*smoothstep(.005,.04,joint);
    light*=.66+.34*wall.y;
    light*=.52+.48*smoothstep(0.,.35,hit);
    // Partitions, a counter and a monitor silhouette at intermediate depth.
    vec2 mid=(start+slope*1.05)/extent;
    if(hit>1.05){
      float partitionMask=1.-smoothstep(.012,.06+pixel,abs(mid.x-(seed-.5)*1.32));
      light*=1.-partitionMask*.85*(1.-smoothstep(.016,.09,pixel));
      if(!bridge){
        float desk=step(mid.y,-.35+seed*.26)*step(abs(mid.x),.86);
        float screen=step(abs(mid.x+seed-.5),.245)*step(abs(mid.y+.11),.19);
        light*=1.-max(desk,screen)*.89;
      }else{
        light*=1.-.9*step(abs(mid.y+.33),.034);
      }
    }
    // Only some rooms have partly lowered slats.
    float blind=cellLight(id+vec2(23.,8.));
    if(!bridge && blind>.48 && p.y>1.-(blind-.48)*3.5){
      float slat=.5+.5*cos((p.y+.04*slope.y)*62.)*(1.-smoothstep(.008,.025,pixel));
      light=mix(light,.12+.24*seed,.48+.42*slat);
    }
    return tint*(light+.045);
  }

  vec3 glazing(vec2 uv,vec3 metal,float grazing,vec3 detail,bool bridge){
    vec2 tile=uv/(bridge?vec2(3.,4.):vec2(3.2,4.2));
    vec2 room=floor(tile);
    vec2 p=fract(tile)-.5;
    if(bridge){p.y=uv.y/4.;room.y=0.;}
    vec2 halfSize=bridge?vec2(.48,.415):vec2(.423,.227);
    vec2 q=p/halfSize;
    float edge=max(abs(q.x),abs(q.y));
    vec2 footprint=fwidth(tile);
    float pixel=max(footprint.x,footprint.y);
    float aa=clamp(.5*max(footprint.x/halfSize.x,footprint.y/halfSize.y),.008,.23);
    float group=cellLight(floor(room/vec2(4.,2.)));
    float panel=cellLight(room);
    // Shared lighting across office suites, with dark stretches between floors.
    float suite=cellLight(floor(room/vec2(4.,1.))+vec2(7.,13.));
    float lit=bridge?1.:step(.58,.42*group+.58*suite)*step(.43,panel);
    // Mostly warm offices (amber, warm white), some cool white, at the
    // brightness the cyan rooms had; skybridge corridors stay cool.
    float kind=cellLight(room+vec2(5.,11.));
    vec3 tint=bridge?vec3(.065,.19,.27):kind<.4?vec3(.32,.147,.044):kind<.78?vec3(.21,.165,.115):vec3(.12,.17,.24);
    tint*=(.55+.74*panel)*(bridge?1.:.76);
    float aperture=1.-smoothstep(1.-aa,1.+aa,edge);
    float emission=mix((bridge?.31:.37*lit)*aperture,bridge?.25:.023,smoothstep(.27,.85,pixel));
    vec3 farColor=metal*.86+tint*emission;
    if(pixel>.46 || edge>1.19)return farColor;

    vec3 eye=normalize(vLocalEye);
    vec3 tangent=normalize(vec3(vFace.z,0.,-vFace.x));
    vec2 slope=-vec2(dot(tangent,eye),dot(cross(vFace,tangent),eye))/max(.12,dot(vFace,eye));
    vec2 inset=q+slope*(bridge?.035:.078);
    float reveal=max(abs(inset.x),abs(inset.y));
    float glass=1.-smoothstep(.96-aa,.96+aa,max(edge,reveal));
    float mullion=abs(q.x-(panel>.72?.28:0.));
    float divider=1.-smoothstep(.012-aa*.35,.029+aa*.35,mullion);
    float transom=1.-smoothstep(.017-aa*.45,.042+aa*.45,abs(q.y-.61));
    float bars=max(divider,transom)*(1.-smoothstep(.02,.09,pixel));
    vec3 inside=interior(inset,slope,room,panel,tint,bridge,pixel)*lit;
    // The existing night panorama supplies view-dependent glass highlights.
    vec3 reflected=reflect(-normalize(vEye),normalize(vFacing));
    vec2 envUV=equirectUv(reflected);
    vec3 reflection=textureLod(city,envUV,1.+pixel*7.).rgb;
    reflection*=reflection*vec3(.09,.16,.19)*(.35+grazing);
    vec3 pane=inside*(.8+.55*detail.b)+reflection+vec3(.0006,.0015,.003);
    vec3 frame=metal*.46+vec3(.002,.005,.009);
    frame+=vec3(.005,.010,.014)*(1.-smoothstep(.01,.055,abs(edge-1.055)));
    frame+=tint*lit*.09*smoothstep(.58,1.,-q.y);
    vec3 face=mix(metal,frame,1.-smoothstep(1.07,1.16,edge));
    face=mix(face,pane,glass*(1.-.94*bars));
    return mix(face,farColor,smoothstep(.078,.38,pixel));
  }

  vec3 finishColor(){
    vec3 n=normalize(vFacing);
    float sky=clamp(.5+.5*n.y,0.,1.);
    float grazing=pow(max(0.,1.-abs(dot(n,normalize(vEye)))),3.);
    vec3 accent=vStyle<.33?vec3(.52,.006,.003):vStyle<.73?vec3(.014,.22,.35):vec3(.66,.09,.014);
    vec2 uv=abs(n.y)>.96?vSurface.xz:vec2(dot(vSurface.xz,vec2(vFace.z,-vFace.x)),vSurface.y);
    vec3 detail=texture2D(cladding,uv/vec2(98.,49.)).rgb;
    vec2 tile=uv/vec2(3.2,4.2);
    vec2 local=abs(fract(tile)-.5);
    float joint=smoothstep(.45,.5,max(local.x,local.y));
    vec3 metal=vec3(.002,.005,.009)*(.42+.68*cellLight(floor(tile))+.36*cellLight(floor(tile/vec2(4.,2.))));
    metal*=.65+sky*.54+grazing*1.5;
    metal*=.32+detail*2.7;
    metal+=vec3(.002,.005,.009)*smoothstep(.15,.38,detail.r);
    metal*=1.-.7*joint;
    if(vFinish==3. && abs(n.y)<.96)return fixture(metal,accent);
    if(vFinish==4.)return beacon(metal);
    if(vFinish==5.)return fixture(metal,vec3(.24,.56,.81));
    if(vFinish==6.)return fixture(metal,vec3(.7,.12,.009));
    if(vFinish==2.){
      float slat=smoothstep(.48,.6,fract(vSurface.y*1.4));
      return metal*(.24+.9*slat)+vec3(.002,.004,.006)*grazing;
    }
    if(vFinish==0. || abs(n.y)>.96)return metal;
    return glazing(uv,metal,grazing,detail,vFinish==7.);
  }
`;

export function architectureMaterial(time: { readonly value: number }, panels: Texture, city: Texture) {
  const material = new MeshBasicMaterial();
  material.customProgramCacheKey = () => 'architecture-v3';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.worldTime = time;
    shader.uniforms.cladding = { value: panels };
    shader.uniforms.city = { value: city };
    shader.vertexShader =
      varyings +
      `attribute float finish;
       attribute vec2 rail;
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vStyle=instanceColor.r;
      vFinish=finish;
      vRail=rail;
      vSurface=position;
      vFace=normal;
      mat3 basis=mat3(instanceMatrix);
      vEye=cameraPosition-(instanceMatrix * vec4(position,1.)).xyz;
      // The pool stores world transforms with a rotation and a vertical scale.
      vLocalEye=(vEye*basis)/vec3(1.,dot(basis[1],basis[1]),1.);
      vFacing=basis*(normal/vec3(1.,dot(basis[1],basis[1]),1.));
    `,
      );
    shader.fragmentShader =
      varyings +
      shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + surfaces)
        .replace('#include <color_fragment>', 'diffuseColor.rgb=finishColor();');
  };
  return material;
}
