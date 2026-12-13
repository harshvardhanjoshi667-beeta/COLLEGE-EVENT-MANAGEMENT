import type { EventCategory } from '../types/index.ts';
import technicalCover from '../assets/images/category_technical_cover_1795496437237.jpg';
import culturalCover from '../assets/images/category_cultural_cover_1795496439681.jpg';
import sportsCover from '../assets/images/category_sports_cover_1795496437088.jpg';
import workshopsCover from '../assets/images/category_workshops_cover_1795496437290.jpg';

export interface CampusImageAsset {
  src: string;
  alt: string;
}

export const heroCampus: CampusImageAsset = {
  src: '/images/lnct-campus.jpg',
  alt: 'Aerial view of LNCT Campus Bhopal main building with glass dome',
};

export const categoryCovers: Record<EventCategory, CampusImageAsset> = {
  Technical: {
    src: technicalCover,
    alt: 'Students collaborating at code workstations inside a bright university engineering innovation studio',
  },
  Cultural: {
    src: culturalCover,
    alt: 'University auditorium stage illuminated with purple and gold spotlights and acoustic instruments',
  },
  Sports: {
    src: sportsCover,
    alt: 'Golden-hour view of a university athletics track and outdoor campus basketball courts',
  },
  Workshops: {
    src: workshopsCover,
    alt: 'Sunlit university maker studio with students building prototypes and electronics at birchwood tables',
  },
};
