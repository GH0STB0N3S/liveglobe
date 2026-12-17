// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=38';
import {planes} from './planes.js?v=38';
import {alerts} from './alerts.js?v=38';
import {iss} from './iss.js?v=38';
import {outages} from './outages.js?v=38';

export const layers = [quakes, planes, alerts, iss, outages];
