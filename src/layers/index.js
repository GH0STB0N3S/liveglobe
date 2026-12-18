// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=67';
import {alerts} from './alerts.js?v=67';
import {iss} from './iss.js?v=67';
import {outages} from './outages.js?v=67';

export const layers = [quakes, alerts, iss, outages];
