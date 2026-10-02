// npm run reset-password: forgets the access password; the next visit sets a new one.
import { resetPassword } from './auth.ts';

resetPassword();
console.log('已清除访问密码。用手机重新打开一梦，就可以设置新密码。');
