// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=58';
import {alerts} from './alerts.js?v=58';
import {iss} from './iss.js?v=58';
import {outages} from './outages.js?v=58';

export const layers = [quakes, alerts, iss, outages];
