declare module '@mapbox/shp-write' {
  const shpwrite: {
    write(
      data: any[],
      geometryType: string,
      geometries: any[],
      callback: (err: any, result: { shp: DataView; shx: DataView; dbf: DataView }) => void,
    ): void;
    zip(geojson: any, options?: any): Promise<any>;
    download(geojson: any, options?: any): void;
  };
  export default shpwrite;
}
