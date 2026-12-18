// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=62';
import {alerts} from './alerts.js?v=62';
import {iss} from './iss.js?v=62';
import {outages} from './outages.js?v=62';

export const layers = [quakes, alerts, iss, outages];
