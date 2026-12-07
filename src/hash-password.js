import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { hashPassword } from './auth.js';

async function main() {
  const argPassword = process.argv[2];
  let password = argPassword;
  if (!password) {
    const rl = readline.createInterface({ input, output });
    try {
      password = await rl.question('Enter owner password to hash: ');
    } finally {
      rl.close();
    }
  }
  if (!password) {
    console.error('Password cannot be empty.');
    process.exit(1);
  }
  console.log('\nAdd this to your .env or Render environment variables:');
  console.log(`OWNER_PASSWORD_HASH=${hashPassword(password)}`);
}

main();
