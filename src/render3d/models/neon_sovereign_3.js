// 霓虹君王 form 3: everything is in neon_sovereign.js (one file for the 3 forms: same gem, same crown, same materials).
import { FORMS, buildForm } from './neon_sovereign.js';
export const meta = FORMS[3];
export const build = o => buildForm(3, o);
