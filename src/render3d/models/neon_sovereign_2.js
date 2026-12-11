// 霓虹君王 form 2: everything is in neon_sovereign.js (one file for the 3 forms: same gem, same crown, same materials).
import { FORMS, buildForm } from './neon_sovereign.js';
export const meta = FORMS[2];
export const build = o => buildForm(2, o);
