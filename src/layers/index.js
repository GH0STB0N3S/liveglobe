// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=69';
import {alerts} from './alerts.js?v=69';
import {iss} from './iss.js?v=69';
import {outages} from './outages.js?v=69';

export const layers = [quakes, alerts, iss, outages];
