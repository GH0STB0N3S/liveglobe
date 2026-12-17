// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=21';
import {planes} from './planes.js?v=21';
import {alerts} from './alerts.js?v=21';
import {iss} from './iss.js?v=21';
import {outages} from './outages.js?v=21';

export const layers = [quakes, planes, alerts, iss, outages];
