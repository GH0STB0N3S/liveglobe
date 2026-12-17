// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=8';
import {planes} from './planes.js?v=8';
import {alerts} from './alerts.js?v=8';
import {iss} from './iss.js?v=8';
import {outages} from './outages.js?v=8';

export const layers = [quakes, planes, alerts, iss, outages];
