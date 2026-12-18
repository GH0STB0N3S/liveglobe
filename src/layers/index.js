// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=73';
import {alerts} from './alerts.js?v=73';
import {iss} from './iss.js?v=73';
import {outages} from './outages.js?v=73';

export const layers = [quakes, alerts, iss, outages];
