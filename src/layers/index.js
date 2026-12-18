// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=82';
import {alerts} from './alerts.js?v=82';
import {iss} from './iss.js?v=82';
import {outages} from './outages.js?v=82';

export const layers = [quakes, alerts, iss, outages];
