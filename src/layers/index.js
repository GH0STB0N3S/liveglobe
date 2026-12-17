// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=35';
import {planes} from './planes.js?v=35';
import {alerts} from './alerts.js?v=35';
import {iss} from './iss.js?v=35';
import {outages} from './outages.js?v=35';

export const layers = [quakes, planes, alerts, iss, outages];
