// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=34';
import {planes} from './planes.js?v=34';
import {alerts} from './alerts.js?v=34';
import {iss} from './iss.js?v=34';
import {outages} from './outages.js?v=34';

export const layers = [quakes, planes, alerts, iss, outages];
