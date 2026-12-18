// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=79';
import {alerts} from './alerts.js?v=79';
import {iss} from './iss.js?v=79';
import {outages} from './outages.js?v=79';

export const layers = [quakes, alerts, iss, outages];
