// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=48';
import {planes} from './planes.js?v=48';
import {alerts} from './alerts.js?v=48';
import {iss} from './iss.js?v=48';
import {outages} from './outages.js?v=48';

export const layers = [quakes, planes, alerts, iss, outages];
