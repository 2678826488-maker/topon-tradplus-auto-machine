import {cli} from './lark-local.mjs';
export async function updatePrivateCard(token,card){
 if(typeof token!=='string'||!token||token.length>4096)return false;
 try{await cli(['api','POST','/open-apis/interactive/v1/card/update','--as','bot','--format','json','--data','-'],{token,card},20000);return true;}catch{return false;}
}
