import {requireValue} from '../src/storage.mjs';
import {platformFromField} from '../src/iteration-matching.mjs';
// The explicit platform applies only to named targets, and only if the source
// field is blank or agrees with the confirmation. No sheet mutation occurs.
export async function confirmedPlatformProject({name,platform,loadProject,readPlatform}){
 requireValue(['VD09','VD09B'].includes(name)&&platform==='topon','CONFIRMED_PLATFORM_TARGET_INVALID');
 const project=await loadProject(name);
 requireValue(!project.selectionRequired,'PROJECT_VERSION_AMBIGUOUS');
 const current=await readPlatform(project);
 if(current!==undefined&&current!==null&&String(current).trim()!==''){
  let parsed;try{parsed=platformFromField(current);}catch{}
  requireValue(parsed===platform,'AGGREGATION_NOT_EMPTY_REVIEW_REQUIRED');
 }
 return {...project,platform,selectionRequired:false};
}
