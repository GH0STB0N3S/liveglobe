// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=85';
import {alerts} from './alerts.js?v=85';
import {iss} from './iss.js?v=85';
import {outages} from './outages.js?v=85';

export const layers = [quakes, alerts, iss, outages];
