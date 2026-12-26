// node --import ./sim/world/dev/register.mjs ...  — maps 'three' / 'three/addons/' to the vendored copy
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
register(pathToFileURL('./sim/world/dev/hooks.mjs').href, pathToFileURL('./'));
