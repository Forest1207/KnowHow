import {signTicket} from './whiteboard/store.mjs';
import {digest} from './whiteboard/model.mjs';
export async function researchBridgeToken(secret,action,input){return signTicket(secret,{board:'research',member:'service',action:'research:'+action,payloadHash:await digest(input),exp:Date.now()+60000})}
