// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=10';
import {planes} from './planes.js?v=10';
import {alerts} from './alerts.js?v=10';
import {iss} from './iss.js?v=10';
import {outages} from './outages.js?v=10';

export const layers = [quakes, planes, alerts, iss, outages];
