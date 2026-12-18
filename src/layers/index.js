// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=87';
import {alerts} from './alerts.js?v=87';
import {iss} from './iss.js?v=87';
import {outages} from './outages.js?v=87';

import {alliances} from './alliances.js?v=111';
import {satellites} from './satellites.js?v=88';

export const layers = [quakes, alerts, iss, outages, alliances, satellites];
